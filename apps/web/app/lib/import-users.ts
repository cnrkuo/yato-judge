import { AdminUsernameSchema, accepts, EmailSchema, PasswordSchema, parseNetwork } from '@yato/contract';

/**
 * The admin page's bulk import, one user per line:
 *
 *     username, e-mail, password, allowed IP
 *
 * The allowed IP part is optional and may hold several addresses or
 * networks separated by spaces. Blank lines and lines starting with `#` are
 * skipped, and so is a header row (first field "username"). Files from
 * spreadsheets work too: quoted fields, a byte-order mark, Windows line
 * endings. Unquoted, a password may contain commas when an allowed IP
 * follows it. Lines are numbered as written, so errors can name them.
 */

export interface ImportLine {
  line: number;
  username: string;
  email: string;
  password: string;
  allowedNetworks: string[];
}

/**
 * A line's fields. Without quotes, plain commas separate them; with quotes
 * (as spreadsheets write them), a quoted field may hold commas, and `""`
 * inside it is one quote.
 */
function fieldsOf(line: string): { fields: string[]; quoted: boolean } {
  if (!line.includes('"')) return { fields: line.split(',').map((field) => field.trim()), quoted: false };
  const fields: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes && c === '"' && line[i + 1] === '"') {
      field += '"';
      i++;
    } else if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === ',' && !inQuotes) {
      fields.push(field.trim());
      field = '';
    } else {
      field += c;
    }
  }
  fields.push(field.trim());
  return { fields, quoted: true };
}

export function parseImport(text: string): { users: ImportLine[]; errors: { line: number; message: string }[] } {
  const users: ImportLine[] = [];
  const errors: { line: number; message: string }[] = [];
  let first = true;
  // `trim` also drops a byte-order mark and the `\r` of Windows line endings.
  text.split('\n').forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return;
    const { fields, quoted } = fieldsOf(trimmed);
    // A spreadsheet's header row, naming the columns.
    const header = first && fields[0]?.toLowerCase() === 'username';
    first = false;
    if (header) return;
    if (fields.length < 3 || !fields[0] || !fields[1] || !fields[2]) {
      errors.push({ line, message: 'needs a username, an e-mail and a password, separated by commas' });
      return;
    }
    const [username = '', email = ''] = fields;
    // Unquoted, a password may still hold commas when an allowed IP follows it.
    const password = fields.length > 3 && !quoted ? fields.slice(2, -1).join(',') : (fields[2] ?? '');
    const addresses = fields.length > 3 ? (fields.at(-1) ?? '').split(/\s+/).filter(Boolean) : [];
    const allowedNetworks: string[] = [];
    for (const address of addresses) {
      const network = parseNetwork(address);
      if (!network) {
        errors.push({ line, message: `"${address}" is not an IP address or network` });
        return;
      }
      if (!allowedNetworks.includes(network.cidr)) allowedNetworks.push(network.cidr);
    }
    users.push({ line, username, email, password, allowedNetworks });
  });
  return { users, errors };
}

/**
 * The rules every new account follows, checked line by line so the page can
 * say which lines to fix; the API checks them again.
 */
export function checkImport(users: readonly ImportLine[]): { line: number; message: string }[] {
  return users.flatMap(({ line, username, email, password }) => {
    if (!accepts(AdminUsernameSchema, username)) {
      return [{ line, message: 'the username must be 2–30 lowercase letters, digits, dots and underscores' }];
    }
    if (!accepts(EmailSchema, email)) return [{ line, message: 'the e-mail address is not valid' }];
    if (!accepts(PasswordSchema, password)) return [{ line, message: 'the password must be 6–128 characters' }];
    return [];
  });
}
