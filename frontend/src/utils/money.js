const currencyFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});


export const paiseToRupees = (amountPaise) => {

    if (!Number.isSafeInteger(amountPaise)) {
        return null;
    }

    return amountPaise / 100;
};


export const formatMoney = (amountPaise) => {

    const amount = paiseToRupees(amountPaise);

    if (amount === null) {
        return "Not available";
    }

    return currencyFormatter.format(amount);
};