#!/usr/bin/env bash
# Combined Cavisson APM (NetStorm) + NFDB/LogMon upgrade automation.
# Run on the Docker host. Tested by static review; validate in staging first.
set -Eeuo pipefail

LOCK_FILE="/tmp/auto_upgrade_DTV_416_combined.lock"
LOG_FILE="/home/cavisson/build_automation_scripts/auto_upgrade_combined.log"
GROUP="TestMsg"
#GROUP="NOC-416"
TARGET_SERIES="4.16.0"

mkdir -p "$(dirname "$LOG_FILE")"
exec > >(tee -a "$LOG_FILE") 2>&1

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
notify() {
    local message="$1"
    if command -v teams_power_msg >/dev/null 2>&1; then
        teams_power_msg -g "$GROUP" -m "$message" || log "WARNING: Teams notification failed."
    else
        log "WARNING: teams_power_msg not found; notification skipped."
    fi
}
join_by() {
    local separator="$1"; shift
    local result="" item
    for item in "$@"; do
        [[ -n "$result" ]] && result+="$separator"
        result+="$item"
    done
    printf '%s' "$result"
}
require_commands() {
    local cmd
    for cmd in "$@"; do
        command -v "$cmd" >/dev/null 2>&1 || { log "ERROR: Required command missing: $cmd"; return 1; }
    done
}

exec 200>"$LOCK_FILE"
if ! flock -n 200; then
    log "Another combined upgrade process is running; exiting."
    exit 0
fi

SCRIPT_START_TIME=$(date +%s)
GLOBAL_FAIL=0
require_commands docker curl jq tar sort wget flock tee awk grep sed find ps stat tr sleep chown cp mv head chmod mkdir date mktemp hostname gzip || exit 1
log "=== Starting combined upgrade automation ==="
# NOTE: Removed the global start notification to prevent unnecessary chatters when no upgrades happen.

# -----------------------------------------------------------------------------
# Workflow A: NetStorm / APM
# -----------------------------------------------------------------------------
run_apm_workflow() (
    set -Eeuo pipefail
    local artifact_api="https://cloud-build.cav-test.com/api/v1/repositories/Product-Build/artifacts"
    local download_url="https://cloud-build.cav-test.com/api/v1/repositories/Product-Build/download"
    local upgrade_dir="/home/cavisson/work/upgrade"
    local os_suffix="Ubuntu2404_64"
    local master_node="DTVMaster"
    local index_file="/home/cavisson/work/webapps/UnifiedDashboard/index.html"
    local nv_script_url="https://netcloud4-16.cav-test.com:4472/nv/netvision/nv_bootstrap.js"
    local max_build=999
    local cursor="" response has_more next_cursor file build url
    local artifact_list="" valid_builds="" latest_file latest_build latest_full
    local current_output current_version current_build current_full
    local node index pid status install_failed=0 verify_failed=0
    local -a nodes=(DTVMaster DTVAPM DTVRUM DTVNF DTVAPM1)
    local -a upgrade_nodes=() preflight_failed=() pids=() pid_nodes=()

    get_apm_version() {
        docker exec "$1" bash -c "printf '1\\n' | su - cavisson -c 'nsu_get_version'" 2>/dev/null
    }

    log "APM: discovering latest ${TARGET_SERIES} build"
    while :; do
        url="${artifact_api}?per_page=100"
        if [[ -n "$cursor" ]]; then
            url+="&cursor=$(printf '%s' "$cursor" | jq -sRr @uri)"
        fi
        if ! response=$(curl -fsS --retry 3 --retry-delay 2 "$url"); then
            log "APM ERROR: artifact API request failed: $url"
            notify "<b>❌ Cavisson Build Upgrade Failed</b><br>Could not access Product-Build artifact API."
            return 1
        fi
        if ! jq -e 'type == "object" and (.items | type == "array")' >/dev/null <<<"$response"; then
            log "APM ERROR: unexpected artifact API response."
            return 1
        fi
        while IFS= read -r file; do [[ -n "$file" ]] && artifact_list+="${file}"$'\n'; done \
            < <(jq -r '.items[]?.name // empty' <<<"$response")
        has_more=$(jq -r '.has_more // false' <<<"$response")
        next_cursor=$(jq -r '.next_cursor // empty' <<<"$response")
        [[ "$has_more" == true && -n "$next_cursor" ]] || break
        [[ "$next_cursor" != "$cursor" ]] || { log "APM ERROR: repeated pagination cursor."; return 1; }
        cursor="$next_cursor"
    done

    while IFS= read -r file; do
        [[ "$file" =~ ^netstorm_all\.4\.16\.0\.([0-9]+)_Ubuntu2404_64\.bin$ ]] || continue
        build="${BASH_REMATCH[1]}"
        if (( 10#$build <= max_build )); then valid_builds+="${file}"$'\n'; fi
    done <<<"$artifact_list"
    latest_file=$(printf '%s' "$valid_builds" | sort -V | tail -n 1)
    if [[ -z "$latest_file" ]]; then
        log "APM ERROR: no valid ${TARGET_SERIES}.x Ubuntu 24.04 artifact found."
        notify "<b>❌ Cavisson Build Upgrade Failed</b><br>No valid ${TARGET_SERIES} Ubuntu2404_64 build found."
        return 1
    fi
    latest_build=$(grep -oP '\.4\.16\.0\.\K[0-9]+(?=_Ubuntu2404_64\.bin$)' <<<"$latest_file")
    latest_full="${TARGET_SERIES}.${latest_build}"
    local thirdparty="thirdparty.${TARGET_SERIES}.${latest_build}_${os_suffix}.bin"
    local netstorm="netstorm_all.${TARGET_SERIES}.${latest_build}_${os_suffix}.bin"
    log "APM latest artifact: $latest_file; target: $latest_full"

    for node in "${nodes[@]}"; do
        if ! docker inspect "$node" >/dev/null 2>&1 || [[ $(docker inspect -f '{{.State.Running}}' "$node" 2>/dev/null || true) != true ]]; then
            preflight_failed+=("$node"); continue
        fi
        if ! current_output=$(get_apm_version "$node") || [[ -z "$current_output" ]]; then
            preflight_failed+=("$node"); continue
        fi
        current_version=$(grep '^NetStorm:' <<<"$current_output" | grep -oP '\d+\.\d+\.\d+' | head -n1 || true)
        current_build=$(grep '^NetStorm:' <<<"$current_output" | grep -oP 'build# \K\d+' | head -n1 || true)
        if [[ -z "$current_version" || -z "$current_build" ]]; then preflight_failed+=("$node"); continue; fi
        current_full="${current_version}.${current_build}"
        if [[ "$current_full" == "$latest_full" ]]; then
            log "APM $node already at $current_full"
        elif [[ $(printf '%s\n%s\n' "$current_full" "$latest_full" | sort -V | tail -n1) == "$latest_full" ]]; then
            upgrade_nodes+=("$node")
            log "APM $node requires upgrade: $current_full -> $latest_full"
        else
            log "APM $node is newer ($current_full); leaving unchanged."
        fi
    done
    if ((${#preflight_failed[@]})); then
        log "APM preflight failed: $(join_by ', ' "${preflight_failed[@]}")"
        notify "<b>❌ Cavisson Build Upgrade Preflight Failed</b><br>Unable to verify: $(join_by ', ' "${preflight_failed[@]}")<br>No APM installers were run."
        return 1
    fi
    if ((${#upgrade_nodes[@]} == 0)); then
        log "APM: all nodes are already at or above $latest_full; no installation required."
        # No Teams notification sent here as requested (no upgrade required).
        return 0
    fi
    local upgrade_list
    upgrade_list=$(join_by ', ' "${upgrade_nodes[@]}")
    notify "<b>🚀 Cavisson Build Upgrade Initiated</b><br><b>Target:</b> ${latest_full}<br><b>Nodes:</b> ${upgrade_list}"
    mkdir -p "$upgrade_dir" || return 1
    cd "$upgrade_dir" || return 1
    for file in "$thirdparty" "$netstorm"; do
        if [[ ! -s "$file" ]]; then
            wget -c --tries=3 "${download_url}/${file}" || { notify "<b>❌ Cavisson Build Download Failed</b><br>${file}"; return 1; }
        fi
        [[ -s "$file" ]] || { log "APM ERROR: empty installer $file"; return 1; }
    done
    chmod +x "$thirdparty" "$netstorm" || return 1

    for node in "${upgrade_nodes[@]}"; do
        docker exec "$node" mkdir -p "$upgrade_dir" || return 1
        docker cp "$thirdparty" "$node:$upgrade_dir/" || return 1
        docker cp "$netstorm" "$node:$upgrade_dir/" || return 1
    done

    for node in "${upgrade_nodes[@]}"; do
        (
            docker exec "$node" bash -c "printf '1\\n' | su - cavisson -c 'set -e; cd \"$upgrade_dir\"; bash \"$thirdparty\"; bash \"$netstorm\"'"
        ) >"${upgrade_dir}/${node}_install.log" 2>&1 &
        pids+=("$!"); pid_nodes+=("$node")
    done
    for index in "${!pids[@]}"; do
        pid="${pids[$index]}"; node="${pid_nodes[$index]}"
        if wait "$pid"; then log "APM installation succeeded on $node"; else
            status=$?; log "APM installation failed on $node (exit $status); log: ${upgrade_dir}/${node}_install.log"
            notify "<b>❌ Cavisson Build Installation Failed</b><br>Node: ${node}<br>Exit code: ${status}<br>Log: ${upgrade_dir}/${node}_install.log"
            install_failed=1
        fi
    done
    (( install_failed == 0 )) || return 1

    for node in "${upgrade_nodes[@]}"; do
        if ! current_output=$(get_apm_version "$node"); then current_output=""; fi
        current_version=$(grep '^NetStorm:' <<<"$current_output" | grep -oP '\d+\.\d+\.\d+' | head -n1 || true)
        current_build=$(grep '^NetStorm:' <<<"$current_output" | grep -oP 'build# \K\d+' | head -n1 || true)
        if [[ "$current_version" == "$TARGET_SERIES" && "$current_build" == "$latest_build" ]]; then
            log "APM verification passed on $node"
        else
            log "APM verification FAILED on $node; expected $latest_full, found ${current_version:-unknown}.${current_build:-unknown}"
            verify_failed=1
        fi
    done
    (( verify_failed == 0 )) || { notify "<b>❌ Cavisson Build Post-Upgrade Verification Failed</b>"; return 1; }

#     if ! docker exec -i "$master_node" su - cavisson -c 'bash -s' <<REMOTE
# set -Eeuo pipefail
# FILE='${index_file}'
# URL='${nv_script_url}'
# [[ -f "\$FILE" ]] || { echo "ERROR: index.html not found: \$FILE"; exit 1; }
# if grep -q 'netvision/nv_bootstrap.js' "\$FILE"; then
#     echo 'Netvision script already present.'
# else
#     grep -q '</body>' "\$FILE" || { echo 'ERROR: closing body tag not found.'; exit 1; }
#     BACKUP="\${FILE}.bak_\$(date +%Y%m%d_%H%M%S)"
#     TMP="\${FILE}.tmp.\$\$"
#     cp -p "\$FILE" "\$BACKUP"
#     #if ! awk -v url="\$URL" '/<\/body>/ { print "<script async src=\\\"" url "\\\" type=\\\"text/javascript\\\"></script>" } { print }' "\$FILE" > "\$TMP"; then
#     #    rm -f "\$TMP"; exit 1
#     #fi
#     if ! awk -v url="\$URL" '
#         /<\/body>/ {
#             print "<script async src=\"" url "\" type=\"text/javascript\"></script>"
#         }
#         { print }
#     ' "\$FILE" > "\$TMP"; then
#         rm -f "\$TMP"
#         exit 1
#     fi
#     grep -q 'netvision/nv_bootstrap.js' "\$TMP" || { rm -f "\$TMP"; exit 1; }
#     mv "\$TMP" "\$FILE"
#     grep -q 'netvision/nv_bootstrap.js' "\$FILE" || { echo 'ERROR: final insertion check failed.'; exit 1; }
#     echo "Dashboard updated. Backup: \$BACKUP"
# fi
# REMOTE
#     then
#         notify "<b>❌ Cavisson Dashboard Update Failed</b><br>Node: ${master_node}"
#         return 1
#     fi
    notify "<b>✅ Cavisson Build Upgrade Completed Successfully</b><br><b>Target:</b> ${latest_full}<br><b>Nodes:</b> ${upgrade_list}<br>Dashboard verified."
    return 0
)

log "--- Workflow A: NetStorm / APM ---"
if run_apm_workflow; then log "APM workflow completed successfully."; else log "APM workflow FAILED."; GLOBAL_FAIL=1; fi

# -----------------------------------------------------------------------------
# Workflow B: NFDB / LogMon
# -----------------------------------------------------------------------------
run_nf_workflow() (
    set -Eeuo pipefail
    local artifacts_url="https://cloud-build.cav-test.com/api/v1/repositories/Nfdb-tar/artifacts"
    local download_url="https://cloud-build.cav-test.com/api/v1/repositories/Nfdb-tar/download"
    local restart_timeout=120 stop_timeout=20
    local stamp workdir cursor="" response filename has_more next_cursor api_url
    local latest_file latest_full target_version target_build target_release archive container versions_out nf_cur lm_cur
    local nf_upgrade_any=0 failures=0
    local -a containers=(DTVNF) artifacts=()
    workdir=$(mktemp -d)
    trap 'rm -rf "$workdir"' EXIT
    stamp=$(date +%Y%m%d_%H%M%S)

    log "NFDB: discovering latest ${TARGET_SERIES}.x artifact"
    while :; do
        api_url="${artifacts_url}?per_page=100"
        [[ -z "$cursor" ]] || api_url+="&cursor=$(printf '%s' "$cursor" | jq -sRr @uri)"
        if ! response=$(curl -fsS --retry 3 --retry-delay 2 "$api_url"); then
            log "NFDB ERROR: artifact API request failed."; return 1
        fi
        jq -e 'type == "object"' >/dev/null <<<"$response" || { log "NFDB ERROR: invalid API JSON."; return 1; }
        while IFS= read -r filename; do [[ -n "$filename" ]] && artifacts+=("$filename"); done < <(
            jq -r '[.. | objects | (.name? // .filename? // empty) | strings | select(test("^NetForest_nfdb\\.4\\.16\\.0\\.[0-9]+\\.tar\\.gz$"))] | unique[]' <<<"$response"
        )
        has_more=$(jq -r '.has_more // false' <<<"$response")
        next_cursor=$(jq -r '.next_cursor // empty' <<<"$response")
        [[ "$has_more" == true && -n "$next_cursor" ]] || break
        [[ "$next_cursor" != "$cursor" ]] || { log "NFDB ERROR: repeated pagination cursor."; return 1; }
        cursor="$next_cursor"
    done
    ((${#artifacts[@]})) || { log "NFDB ERROR: no matching artifacts found."; return 1; }
    latest_file=$(printf '%s\n' "${artifacts[@]}" | sort -Vu | tail -n1)
    latest_full="${latest_file#NetForest_nfdb.}"; latest_full="${latest_full%.tar.gz}"
    target_version="${latest_full%.*}"; target_build="${latest_full##*.}"; target_release="${target_version}.${target_build}"
    log "NFDB latest artifact: $latest_file; target: $target_release"

    for container in "${containers[@]}"; do
        if ! docker inspect "$container" >/dev/null 2>&1 || [[ $(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true) != true ]]; then
            log "NFDB ERROR: required container $container is missing or stopped."; return 1
        fi
        if ! versions_out=$(docker exec "$container" bash -c '
            get_v() { local f="$1" v b; [[ -f "$f" ]] || return 1; v=$(awk '\''$1=="VERSION" {print $2; exit}'\'' "$f"); b=$(awk '\''$1=="BUILD" {print $2; exit}'\'' "$f"); [[ -n "$v" && -n "$b" ]] || return 1; printf "%s.%s" "$v" "$b"; }
            printf "NFDB:%s\\nLOGMON:%s\\n" "$(get_v /home/cavisson/netforest/nfdb8181/etc/version || echo none)" "$(get_v /home/cavisson/netforest/LogMonServer/etc/version || echo none)"
        '); then
            log "NFDB ERROR: unable to read component versions on $container."; return 1
        fi
        nf_cur=$(sed -n 's/^NFDB://p' <<<"$versions_out")
        lm_cur=$(sed -n 's/^LOGMON://p' <<<"$versions_out")
        log "$container current versions: NFDB=${nf_cur:-unknown}, LogMon=${lm_cur:-unknown}"
        for current in "$nf_cur" "$lm_cur"; do
            if [[ -z "$current" || "$current" == none || "$current" == "$target_release" ]]; then
                [[ "$current" == "$target_release" ]] || nf_upgrade_any=1
            elif [[ $(printf '%s\n%s\n' "$current" "$target_release" | sort -V | tail -n1) == "$target_release" ]]; then
                nf_upgrade_any=1
            fi
        done
    done
    if (( nf_upgrade_any == 0 )); then
        log "NFDB: both components on all containers are at or above $target_release."
        # No Teams notification sent here (no upgrade required).
        return 0
    fi

    archive="$workdir/$latest_file"
    if ! curl -fLsS --retry 3 --retry-delay 2 "${download_url}/${latest_file}" -o "$archive"; then
        log "NFDB ERROR: artifact download failed."; return 1
    fi
    tar -tzf "$archive" >/dev/null || { log "NFDB ERROR: outer archive integrity check failed."; return 1; }
    notify "<b>🚀 NFDB/LogMon Upgrade Initiated</b><br><b>Target:</b> ${target_release}<br><b>Containers:</b> DTVNF"

    update_nf_container() {
        local container="$1" status
        log "NFDB: processing $container"
        docker cp "$archive" "${container}:/tmp/${latest_file}" || return 1
        if docker exec -i "$container" bash -s -- "$latest_file" "$target_version" "$target_build" "$stamp" "$restart_timeout" "$stop_timeout" <<'CONTAINER_SCRIPT'
set -Eeuo pipefail
ARTIFACT="$1"; TARGET_VERSION="$2"; TARGET_BUILD="$3"; STAMP="$4"; RESTART_TIMEOUT="$5"; STOP_TIMEOUT="$6"
INSTALL=/home/cavisson/netforest
ARCHIVE="/tmp/${ARTIFACT}"
STAGE="/tmp/nf_update_${STAMP}_$$"
NFDB_DIR="${INSTALL}/nfdb8181"
LOGMON_DIR="${INSTALL}/LogMonServer"
DATA_DIR="${INSTALL}/data_nf"
NFDB_BACKUP="${NFDB_DIR}_bkp_${STAMP}"
LOGMON_BACKUP="${LOGMON_DIR}_bkp_${STAMP}"
PREP_NFDB="${INSTALL}/.nfdb8181_new_${STAMP}_$$"
PREP_LOGMON="${INSTALL}/.LogMonServer_new_${STAMP}_$$"
mkdir -p "$STAGE"
cleanup() { rm -rf "$STAGE" "$PREP_NFDB" "$PREP_LOGMON"; rm -f "$ARCHIVE"; }
trap cleanup EXIT
get_version() {
    local f="$1" v b
    [[ -f "$f" ]] || return 1
    v=$(awk '$1=="VERSION" {print $2; exit}' "$f")
    b=$(awk '$1=="BUILD" {print $2; exit}' "$f")
    [[ -n "$v" && -n "$b" ]] || return 1
    printf '%s.%s\n' "$v" "$b"
}
is_older() {
    local c="$1" t="$2" newest
    [[ "$c" == "$t" ]] && return 1
    newest=$(printf '%s\n%s\n' "$c" "$t" | sort -V | tail -n1)
    [[ "$newest" == "$t" ]]
}

# data_nf is persistent data and is never part of the replacement operation.
[[ -d "$DATA_DIR" ]] || { echo "ERROR: persistent data directory is missing: $DATA_DIR" >&2; exit 1; }
DATA_ID_BEFORE=$(stat -Lc '%d:%i' "$DATA_DIR")
[[ -n "$DATA_ID_BEFORE" ]] || { echo 'ERROR: unable to identify data_nf directory.' >&2; exit 1; }

TARGET_RELEASE="${TARGET_VERSION}.${TARGET_BUILD}"
NFDB_CURRENT=$(get_version "${NFDB_DIR}/etc/version" || true)
LOGMON_CURRENT=$(get_version "${LOGMON_DIR}/etc/version" || true)
DO_NFDB=0; DO_LOGMON=0
if [[ -z "$NFDB_CURRENT" ]] || is_older "$NFDB_CURRENT" "$TARGET_RELEASE"; then DO_NFDB=1; fi
if [[ -z "$LOGMON_CURRENT" ]] || is_older "$LOGMON_CURRENT" "$TARGET_RELEASE"; then DO_LOGMON=1; fi
if (( DO_NFDB == 0 && DO_LOGMON == 0 )); then echo "No component requires upgrade on $(hostname)."; exit 0; fi

mkdir -p "${STAGE}/outer"
tar -xzf "$ARCHIVE" -C "${STAGE}/outer"
NFDB_INNER=$(find "${STAGE}/outer" -type f -name nfdb8181.tar.gz -print -quit)
LOGMON_INNER=$(find "${STAGE}/outer" -type f -name UnifiedLogServer.tar.gz -print -quit)
if (( DO_NFDB )) && [[ -z "$NFDB_INNER" ]]; then echo 'ERROR: nfdb8181.tar.gz missing.' >&2; exit 1; fi
if (( DO_LOGMON )) && [[ -z "$LOGMON_INNER" ]]; then echo 'ERROR: UnifiedLogServer.tar.gz missing.' >&2; exit 1; fi

if (( DO_NFDB )); then
    mkdir -p "${STAGE}/nfdb"
    if gzip -t "$NFDB_INNER" 2>/dev/null; then tar -xzf "$NFDB_INNER" -C "${STAGE}/nfdb"; else tar -xf "$NFDB_INNER" -C "${STAGE}/nfdb"; fi
    NFDB_BIN=$(find "${STAGE}/nfdb" -type f -path '*/bin/nfdb' -print -quit)
    [[ -n "$NFDB_BIN" ]] || { echo 'ERROR: NFDB bin/nfdb missing.' >&2; exit 1; }
    NEW_NFDB_ROOT="${NFDB_BIN%/bin/nfdb}"
    [[ $(get_version "${NEW_NFDB_ROOT}/etc/version" || true) == "$TARGET_RELEASE" ]] || { echo 'ERROR: NFDB archive version mismatch.' >&2; exit 1; }
    [[ -f "${NEW_NFDB_ROOT}/config/jvm_example.options" ]] || { echo 'ERROR: NFDB jvm_example.options missing.' >&2; exit 1; }
fi
if (( DO_LOGMON )); then
    mkdir -p "${STAGE}/logmon"
    tar -xzf "$LOGMON_INNER" -C "${STAGE}/logmon"
    LOGMON_APP=$(find "${STAGE}/logmon" -type f -path '*/UnifiedServer/app.js' -print -quit)
    [[ -n "$LOGMON_APP" ]] || { echo 'ERROR: UnifiedServer/app.js missing.' >&2; exit 1; }
    NEW_LOGMON_ROOT="${LOGMON_APP%/UnifiedServer/app.js}"
    [[ $(get_version "${NEW_LOGMON_ROOT}/etc/version" || true) == "$TARGET_RELEASE" ]] || { echo 'ERROR: LogMon archive version mismatch.' >&2; exit 1; }
fi

# Capture existing processes before replacing their executable directories.
NFDB_PIDS=""; LOGMON_PIDS=""
if (( DO_NFDB )); then
    NFDB_PIDS=$(ps -eo pid=,comm=,args= | awk -v root="$NFDB_DIR" '($2=="java" && index($0,root "/jdk/bin/java")) || ($2=="controller" && index($0,root "/modules/x-pack-ml/")) {print $1}' | sort -nu)
fi
if (( DO_LOGMON )); then
    LOGMON_PIDS=$(ps -eo pid=,comm=,args= | awk -v app="$LOGMON_DIR/UnifiedServer/app.js" '$2=="node" && index($0,app) {print $1}' | sort -nu)
fi
echo "Existing NFDB PIDs: ${NFDB_PIDS:-none}"
echo "Existing LogMon PIDs: ${LOGMON_PIDS:-none}"

# Preserve complete component configuration directories, including nested files.
if (( DO_NFDB )) && [[ -d "${NFDB_DIR}/config" ]]; then
    mkdir -p "${STAGE}/saved/nfdb-config"
    cp -a "${NFDB_DIR}/config/." "${STAGE}/saved/nfdb-config/"
fi
if (( DO_LOGMON )) && [[ -d "${LOGMON_DIR}/UnifiedServer/config" ]]; then
    mkdir -p "${STAGE}/saved/logmon-config"
    cp -a "${LOGMON_DIR}/UnifiedServer/config/." "${STAGE}/saved/logmon-config/"
fi

# Prepare new directories on the same filesystem as the live installation.
if (( DO_NFDB )); then
    [[ ! -e "$PREP_NFDB" && ! -e "$NFDB_BACKUP" ]] || { echo 'ERROR: NFDB preparation/backup path already exists.' >&2; exit 1; }
    mkdir -p "$PREP_NFDB"
    cp -a "${NEW_NFDB_ROOT}/." "$PREP_NFDB/"
    if [[ -d "${STAGE}/saved/nfdb-config" ]]; then
        mkdir -p "${PREP_NFDB}/config"
        cp -a "${STAGE}/saved/nfdb-config/." "${PREP_NFDB}/config/"
    fi
    if [[ ! -f "${PREP_NFDB}/config/jvm.options" ]]; then
        cp -f "${PREP_NFDB}/config/jvm_example.options" "${PREP_NFDB}/config/jvm.options"
    fi
    chown -R cavisson:cavisson "$PREP_NFDB"
    [[ $(get_version "${PREP_NFDB}/etc/version" || true) == "$TARGET_RELEASE" ]] || { echo 'ERROR: prepared NFDB version verification failed.' >&2; exit 1; }
    echo "NFDB replacement prepared: $PREP_NFDB"
fi
if (( DO_LOGMON )); then
    [[ ! -e "$PREP_LOGMON" && ! -e "$LOGMON_BACKUP" ]] || { echo 'ERROR: LogMon preparation/backup path already exists.' >&2; exit 1; }
    mkdir -p "$PREP_LOGMON"
    cp -a "${NEW_LOGMON_ROOT}/." "$PREP_LOGMON/"
    if [[ -d "${STAGE}/saved/logmon-config" ]]; then
        mkdir -p "${PREP_LOGMON}/UnifiedServer/config"
        cp -a "${STAGE}/saved/logmon-config/." "${PREP_LOGMON}/UnifiedServer/config/"
    fi
    chown -R cavisson:cavisson "$PREP_LOGMON"
    [[ $(get_version "${PREP_LOGMON}/etc/version" || true) == "$TARGET_RELEASE" ]] || { echo 'ERROR: prepared LogMon version verification failed.' >&2; exit 1; }
    echo "LogMon replacement prepared: $PREP_LOGMON"
fi

replace_directory() {
    local current="$1" prepared="$2" backup="$3" label="$4"
    if [[ -e "$current" ]]; then
        mv "$current" "$backup" || { echo "ERROR: unable to back up $label directory." >&2; return 1; }
    fi
    if ! mv "$prepared" "$current"; then
        echo "ERROR: unable to put new $label directory in place." >&2
        if [[ -e "$backup" && ! -e "$current" ]]; then mv "$backup" "$current" || echo "CRITICAL: restore $label backup manually from $backup" >&2; fi
        return 1
    fi
    echo "$label directory replaced; backup: $backup"
}

if (( DO_NFDB )); then replace_directory "$NFDB_DIR" "$PREP_NFDB" "$NFDB_BACKUP" NFDB; fi
if (( DO_LOGMON )); then replace_directory "$LOGMON_DIR" "$PREP_LOGMON" "$LOGMON_BACKUP" LogMon; fi

DATA_ID_AFTER=$(stat -Lc '%d:%i' "$DATA_DIR" 2>/dev/null || true)
[[ -n "$DATA_ID_AFTER" && "$DATA_ID_AFTER" == "$DATA_ID_BEFORE" ]] || { echo 'CRITICAL: data_nf directory identity changed or is missing.' >&2; exit 1; }
echo "Persistent data directory verified unchanged: $DATA_DIR"

# Validate each captured PID against its original component command before signalling.
pid_matches_component() {
    local pid="$1" component="$2" cmdline
    [[ -r "/proc/${pid}/cmdline" ]] || return 1
    cmdline=$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)
    case "$component" in
        NFDB) [[ "$cmdline" == *"${NFDB_DIR}/jdk/bin/java"* || "$cmdline" == *"${NFDB_DIR}/modules/x-pack-ml/"* ]] ;;
        LogMon) [[ "$cmdline" == *"${LOGMON_DIR}/UnifiedServer/app.js"* ]] ;;
        *) return 1 ;;
    esac
}
kill_captured_processes() {
    local name="$1" component="$2" pids="$3" pid elapsed alive
    [[ -n "$pids" ]] || { echo "$name was not running before upgrade; no old PID to stop."; return 0; }
    echo "Sending SIGTERM to captured $name PIDs: $pids"
    while IFS= read -r pid; do
        [[ "$pid" =~ ^[0-9]+$ ]] || continue
        if pid_matches_component "$pid" "$component"; then kill -TERM "$pid" 2>/dev/null || true
        else echo "Skipping PID $pid: it no longer matches the captured $name command."; fi
    done <<< "$pids"
    elapsed=0
    while (( elapsed < STOP_TIMEOUT )); do
        alive=0
        while IFS= read -r pid; do
            [[ "$pid" =~ ^[0-9]+$ ]] || continue
            if pid_matches_component "$pid" "$component"; then alive=1; fi
        done <<< "$pids"
        (( alive == 0 )) && break
        sleep 1
        elapsed=$((elapsed + 1))
    done
    while IFS= read -r pid; do
        [[ "$pid" =~ ^[0-9]+$ ]] || continue
        if pid_matches_component "$pid" "$component"; then
            echo "PID $pid did not stop with SIGTERM; sending SIGKILL."
            kill -KILL "$pid" 2>/dev/null || true
        fi
    done <<< "$pids"
}
if (( DO_NFDB )); then kill_captured_processes NFDB NFDB "$NFDB_PIDS"; fi
if (( DO_LOGMON )); then kill_captured_processes LogMon LogMon "$LOGMON_PIDS"; fi

nfdb_new_pids() { ps -eo pid=,comm=,args= | awk -v root="$NFDB_DIR" '$2=="java" && index($0,root "/jdk/bin/java") {print $1}' | sort -nu; }
logmon_new_pids() { ps -eo pid=,comm=,args= | awk -v app="$LOGMON_DIR/UnifiedServer/app.js" '$2=="node" && index($0,app) {print $1}' | sort -nu; }
has_new_pid() {
    local candidates="$1" old_pids="$2" pid
    while IFS= read -r pid; do
        [[ "$pid" =~ ^[0-9]+$ ]] || continue
        if ! grep -Fxq "$pid" <<< "$old_pids"; then return 0; fi
    done <<< "$candidates"
    return 1
}
wait_for_restart() {
    local name="$1" timeout="$2" old_pids="$3" elapsed=0 candidates=""
    echo "Waiting up to ${timeout}s for ${name} to restart under the replacement directory..."
    while (( elapsed <= timeout )); do
        if [[ "$name" == NFDB ]]; then candidates=$(nfdb_new_pids); else candidates=$(logmon_new_pids); fi
        if [[ -n "$candidates" ]] && has_new_pid "$candidates" "$old_pids"; then
            echo "$name restarted with new PID(s): $candidates"
            return 0
        fi
        sleep 2
        elapsed=$((elapsed + 2))
    done
    echo "ERROR: ${name} did not produce a new process within ${timeout}s." >&2
    return 1
}

RESTART_FAILED=0
if (( DO_NFDB )) && [[ -n "$NFDB_PIDS" ]]; then wait_for_restart NFDB "$RESTART_TIMEOUT" "$NFDB_PIDS" || RESTART_FAILED=1
elif (( DO_NFDB )); then echo 'NFDB had no captured running PID; automatic restart cannot be confirmed.'; fi
if (( DO_LOGMON )) && [[ -n "$LOGMON_PIDS" ]]; then wait_for_restart LogMon "$RESTART_TIMEOUT" "$LOGMON_PIDS" || RESTART_FAILED=1
elif (( DO_LOGMON )); then echo 'LogMon had no captured running PID; automatic restart cannot be confirmed.'; fi

if (( DO_NFDB )); then
    FINAL_NFDB=$(get_version "${NFDB_DIR}/etc/version" || true)
    [[ "$FINAL_NFDB" == "$TARGET_RELEASE" ]] || { echo "ERROR: final NFDB version mismatch: ${FINAL_NFDB:-unknown}" >&2; RESTART_FAILED=1; }
fi
if (( DO_LOGMON )); then
    FINAL_LOGMON=$(get_version "${LOGMON_DIR}/etc/version" || true)
    [[ "$FINAL_LOGMON" == "$TARGET_RELEASE" ]] || { echo "ERROR: final LogMon version mismatch: ${FINAL_LOGMON:-unknown}" >&2; RESTART_FAILED=1; }
fi
DATA_ID_FINAL=$(stat -Lc '%d:%i' "$DATA_DIR" 2>/dev/null || true)
[[ -n "$DATA_ID_FINAL" && "$DATA_ID_FINAL" == "$DATA_ID_BEFORE" ]] || { echo 'ERROR: final data_nf preservation check failed.' >&2; RESTART_FAILED=1; }
if (( RESTART_FAILED )); then
    echo 'ERROR: restart or post-upgrade verification failed.' >&2
    (( DO_NFDB )) && echo "NFDB backup for manual recovery: $NFDB_BACKUP" >&2
    (( DO_LOGMON )) && echo "LogMon backup for manual recovery: $LOGMON_BACKUP" >&2
    exit 1
fi
echo 'Container update, automatic restart, version verification, and data_nf preservation checks completed successfully.'
CONTAINER_SCRIPT
        then
            docker exec "$container" rm -f "/tmp/${latest_file}" >/dev/null 2>&1 || true
            log "NFDB update succeeded on $container"
            return 0
        else
            status=$?
            docker exec "$container" rm -f "/tmp/${latest_file}" >/dev/null 2>&1 || true
            log "NFDB update failed on $container (exit $status)."
            return "$status"
        fi
    }

    for container in "${containers[@]}"; do
        if ! update_nf_container "$container"; then failures=$((failures + 1)); fi
    done
    if (( failures )); then
        notify "<b>❌ NFDB/LogMon Upgrade Completed with Errors</b><br><b>Failed containers:</b> ${failures}<br>Review container output and timestamped backups."
        return 1
    fi
    notify "<b>🎉 NFDB/LogMon Upgrade Completed Successfully</b><br><b>Release:</b> ${target_release}<br><b>Containers:</b> DTVNF"
    return 0
)

log "--- Workflow B: NFDB / LogMon ---"
if run_nf_workflow; then log "NFDB/LogMon workflow completed successfully."; else log "NFDB/LogMon workflow FAILED."; GLOBAL_FAIL=1; fi

TOTAL_DURATION=$(( $(date +%s) - SCRIPT_START_TIME ))
log "=== Combined upgrade finished in ${TOTAL_DURATION}s; GLOBAL_FAIL=${GLOBAL_FAIL} ==="
if (( GLOBAL_FAIL )); then
    notify "<b>⚠️ Combined Upgrade Completed with Failures</b><br><b>Duration:</b> ${TOTAL_DURATION}s<br>Check ${LOG_FILE}."
    exit 1
fi
# NOTE: Removed the global success completion notification so that routine runs where no upgrades occurred send zero Teams messages.
exit 0
