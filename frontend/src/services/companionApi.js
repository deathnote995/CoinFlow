import {apiRequest} from "./apiClient.js";
export const listCompanion=signal=>apiRequest("/companion",{protectedRequest:true,signal});
export const createPairing=label=>apiRequest("/companion/pair",{method:"POST",payload:{label},protectedRequest:true});
export const revokeDevice=id=>apiRequest("/companion/devices/"+encodeURIComponent(id)+"/revoke",{method:"POST",payload:{},protectedRequest:true});
export const resolveAccount=(id,payload)=>apiRequest("/companion/accounts/"+encodeURIComponent(id)+"/resolve",{method:"POST",payload,protectedRequest:true});
