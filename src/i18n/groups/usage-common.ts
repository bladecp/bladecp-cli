// Messages shared by the GPU, AI models and balance commands. Keys start with
// "usageCommon.". Every key exists in the three languages with the same
// {placeholders}, and the em dash is never used.

export const en = {
  'usageCommon.error.amount':
    'Option {option} needs an amount in the currency of your balance, such as 20 or 20.50, got "{value}".',
  'usageCommon.error.amountOrNone':
    'Option {option} needs an amount in the currency of your balance (such as 20 or 20.50) or "none", got "{value}".',
  'usageCommon.error.range':
    'Option {option} needs a whole number from {min} to {max}, got "{value}".',
  'usageCommon.minutes': '{minutes} min',
  'usageCommon.hours': '{hours} h',
  'usageCommon.hoursMinutes': '{hours} h {minutes} min',
  'usageCommon.days': 'more than {days} days',
};

export const ptBR: Record<keyof typeof en, string> = {
  'usageCommon.error.amount':
    'A opção {option} precisa de um valor na moeda do seu saldo, como 20 ou 20.50, e recebeu "{value}".',
  'usageCommon.error.amountOrNone':
    'A opção {option} precisa de um valor na moeda do seu saldo (como 20 ou 20.50) ou "none", e recebeu "{value}".',
  'usageCommon.error.range':
    'A opção {option} precisa de um número inteiro de {min} a {max}, e recebeu "{value}".',
  'usageCommon.minutes': '{minutes} min',
  'usageCommon.hours': '{hours} h',
  'usageCommon.hoursMinutes': '{hours} h {minutes} min',
  'usageCommon.days': 'mais de {days} dias',
};

export const es: Record<keyof typeof en, string> = {
  'usageCommon.error.amount':
    'La opción {option} necesita un monto en la moneda de tu saldo, como 20 o 20.50, y recibió "{value}".',
  'usageCommon.error.amountOrNone':
    'La opción {option} necesita un monto en la moneda de tu saldo (como 20 o 20.50) o "none", y recibió "{value}".',
  'usageCommon.error.range':
    'La opción {option} necesita un número entero de {min} a {max}, y recibió "{value}".',
  'usageCommon.minutes': '{minutes} min',
  'usageCommon.hours': '{hours} h',
  'usageCommon.hoursMinutes': '{hours} h {minutes} min',
  'usageCommon.days': 'más de {days} días',
};
