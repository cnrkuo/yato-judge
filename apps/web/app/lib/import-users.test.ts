import { describe, expect, it } from 'vitest';
import { checkImport, type ImportLine, parseImport } from './import-users';

describe('parseImport', () => {
  it('reads one user per line: username, e-mail, password and allowed IP', () => {
    expect(
      parseImport('ann, ann@example.com, secret1, 192.168.222.27\nben,ben@example.com,secret2,192.168.222.28'),
    ).toEqual({
      users: [
        {
          line: 1,
          username: 'ann',
          email: 'ann@example.com',
          password: 'secret1',
          allowedNetworks: ['192.168.222.27/32'],
        },
        {
          line: 2,
          username: 'ben',
          email: 'ben@example.com',
          password: 'secret2',
          allowedNetworks: ['192.168.222.28/32'],
        },
      ],
      errors: [],
    });
  });

  it('skips blank lines and # comments, keeping line numbers', () => {
    const { users } = parseImport('# class 101\n\nann, ann@example.com, secret1\n');
    expect(users).toEqual([
      { line: 3, username: 'ann', email: 'ann@example.com', password: 'secret1', allowedNetworks: [] },
    ]);
  });

  it('takes several allowed entries separated by spaces', () => {
    const { users } = parseImport('ann, ann@example.com, secret1, 192.168.222.27 10.1.5.0/24');
    expect(users[0]?.allowedNetworks).toEqual(['192.168.222.27/32', '10.1.5.0/24']);
  });

  it('names the line of a missing field or an address it cannot read', () => {
    expect(parseImport('ann, ann@example.com\nben, ben@example.com, secret2, seat-28').errors).toEqual([
      { line: 1, message: 'needs a username, an e-mail and a password, separated by commas' },
      { line: 2, message: '"seat-28" is not an IP address or network' },
    ]);
  });

  it('keeps commas in a password from splitting it: only the first two and the last field are cut', () => {
    const { users } = parseImport('ann, ann@example.com, se,cret, 192.168.222.27');
    expect(users[0]).toMatchObject({ password: 'se,cret', allowedNetworks: ['192.168.222.27/32'] });
  });
});

describe('checkImport', () => {
  const line = (n: number, fields: Partial<ImportLine> = {}): ImportLine => ({
    line: n,
    username: `s${n}`,
    email: `s${n}@example.com`,
    password: 'secret1',
    allowedNetworks: [],
    ...fields,
  });

  it('passes entries that follow the rules for new accounts', () => {
    expect(checkImport([line(1), line(2, { username: 'Ann.Lee' })])).toEqual([]);
  });

  it('names each line that breaks a rule, with what is wrong', () => {
    expect(
      checkImport([line(1, { username: 'a' }), line(2, { email: 'not-an-email' }), line(3, { password: '123' })]),
    ).toEqual([
      { line: 1, message: 'the username must be 2–30 lowercase letters, digits, dots and underscores' },
      { line: 2, message: 'the e-mail address is not valid' },
      { line: 3, message: 'the password must be 6–128 characters' },
    ]);
  });
});
