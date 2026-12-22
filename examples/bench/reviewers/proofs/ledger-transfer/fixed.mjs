/** A ledger: accounts with a balance in cents, and an entry for every change of one. */

export function newLedger(names) {
  return { accounts: new Map(names.map((name) => [name, { balance: 0 }])), entries: [] };
}

function accountOf(ledger, name) {
  const account = ledger.accounts.get(name);
  if (account === undefined) throw new Error(`no account ${name}`);
  return account;
}

function checkAmount(amount) {
  if (!Number.isInteger(amount) || amount < 1) throw new RangeError('amount must be a whole number >= 1');
}

export function deposit(ledger, name, amount) {
  checkAmount(amount);
  accountOf(ledger, name).balance += amount;
  ledger.entries.push({ account: name, amount });
}

/** Moves `amount` cents from the account `from` to the account `to`. */
export function transfer(ledger, from, to, amount) {
  checkAmount(amount);
  const source = accountOf(ledger, from);
  const target = accountOf(ledger, to);
  if (source.balance < amount) throw new Error(`${from} holds less than ${amount}`);
  source.balance -= amount;
  ledger.entries.push({ account: from, amount: -amount });
  target.balance += amount;
  ledger.entries.push({ account: to, amount });
}
