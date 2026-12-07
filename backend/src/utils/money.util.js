
/**
 * Convert a rupee amount to integer paise.
 */
export const rupeesToPaise = (amount) => {

    if (
        typeof amount !== "number" &&
        typeof amount !== "string"
    ) {
        throw new TypeError("Invalid monetary amount");
    }

    const value = String(amount).trim();

    if (!/^-?\d+(\.\d{1,2})?$/.test(value)) {
        throw new TypeError(
            "Amount must have a maximum of two decimal places"
        );
    }

    const negative = value.startsWith("-");

    const [whole, fraction = ""] = value
        .replace(/^-/, "")
        .split(".");

    const paise =
        BigInt(whole) * 100n +
        BigInt(fraction.padEnd(2, "0"));

    const signedPaise = negative ? -paise : paise;

    const result = Number(signedPaise);

    if (!Number.isSafeInteger(result)) {
        throw new RangeError("Monetary amount exceeds supported range");
    }

    return result;
};


/**
 * Convert integer paise to rupees for API responses.
 */
export const paiseToRupees = (amountPaise) => {

    if (amountPaise === null || amountPaise === undefined) {
        return null;
    }

    if (!Number.isSafeInteger(amountPaise)) {
        throw new TypeError("Invalid paise amount");
    }

    return amountPaise / 100;
};


/**
 * Validate an integer paise amount.
 */
export const isValidPaise = (value) => {
    return Number.isSafeInteger(value);
};


/**
 * Validate a positive transaction amount.
 */
export const isPositivePaise = (value) => {
    return Number.isSafeInteger(value) && value > 0;
};


/**
 * Safely add two monetary amounts.
 */
export const addPaise = (first, second) => {

    if (!isValidPaise(first) || !isValidPaise(second)) {
        throw new TypeError("Invalid monetary amount");
    }

    const result = first + second;

    if (!Number.isSafeInteger(result)) {
        throw new RangeError("Monetary amount exceeds supported range");
    }

    return result;
};

