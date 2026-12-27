// Amounts are whole centavos everywhere, so nothing is lost by rounding.
export type Centavos = number;

const pesos = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const showMoney = (amount: Centavos): string => `PHP ${pesos.format(amount / 100)}`;

// A share of an amount, rounded to whole centavos.
export const shareOf = (amount: Centavos, percent: number): Centavos => Math.round((amount * percent) / 100);
