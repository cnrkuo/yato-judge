import './arktype-config.js';
import { type } from 'arktype';

/**
 * The domain errors whose message the web translates. Each key names a
 * message `error_<key>` in apps/web/messages, and its parameters are that
 * message's placeholders. The API still sends the English message too, so
 * other clients (and a web that is older than the API) keep working.
 */
export const ERROR_PARAMS = {
  login_wrong_credentials: type({}),
  login_banned: type({}),
  login_wrong_computer: type({}),
  login_password_changed: type({}),
  login_too_many: type({ minutes: 'number' }),
  too_many_attempts: type({ minutes: 'number' }),
  register_email_taken: type({}),
  register_username_taken: type({}),
  register_taken: type({}),
  register_too_many: type({ minutes: 'number' }),
  settings_wrong_password: type({}),
  submit_closed: type({}),
  submit_language_not_allowed: type({ language: 'string', allowed: 'string' }),
  submit_too_soon: type({ interval: 'number', wait: 'number' }),
  submission_forbidden: type({}),
  submission_frozen: type({}),
  contest_already_registered: type({}),
  contest_ended: type({}),
  contest_wrong_password: type({}),
  contest_registration_closed: type({}),
  contest_scoreboard_closed: type({}),
  contest_reference_closed: type({}),
  problem_forbidden: type({}),
  not_found_problem: type({}),
  not_found_submission: type({}),
  not_found_contest: type({}),
  not_found_user: type({}),
} as const;

export type ErrorKey = keyof typeof ERROR_PARAMS;

/** The parameters each key takes, as the message's placeholders: sorted names. */
export const ERROR_PARAM_NAMES = Object.fromEntries(
  Object.entries(ERROR_PARAMS).map(([key, schema]) => [
    key,
    schema.props.map((prop: { key: string | symbol }) => String(prop.key)).sort(),
  ]),
) as Record<ErrorKey, string[]>;

/** One key with the parameters its message takes. */
export type ErrorDetail = {
  [K in ErrorKey]: { key: K; params: (typeof ERROR_PARAMS)[K]['infer'] };
}[ErrorKey];

/** The shape carried in an oRPC error's `data`, as other clients see it over the wire. */
export const ErrorDataSchema = type({ key: 'string', params: 'Record<string, string | number>' });

/**
 * The detail in `data` when the web can translate it: the key is one this
 * version knows, and the parameters fit that key's schema. Anything else
 * falls back to the English message.
 */
export function errorDetail(data: unknown): ErrorDetail | undefined {
  if (ErrorDataSchema(data) instanceof type.errors) return undefined;
  const { key, params } = data as { key: string; params: Record<string, string | number> };
  if (!Object.hasOwn(ERROR_PARAMS, key)) return undefined;
  const schema = ERROR_PARAMS[key as ErrorKey];
  if (schema(params) instanceof type.errors) return undefined;
  return { key, params } as ErrorDetail;
}
