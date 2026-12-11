import { type LocalePreference, type ThemePreference, UserLevel } from '@yato/contract';
import { ForbiddenError, UnauthorizedError } from './errors.js';

export interface Actor {
  id: number;
  username: string;
  email: string;
  level: UserLevel;
  locale: LocalePreference;
  theme: ThemePreference;
}

export function toActor(user: {
  id: number;
  username: string;
  email: string;
  level: number;
  locale: string;
  theme: string;
}): Actor {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    level: user.level as UserLevel,
    locale: user.locale as LocalePreference,
    theme: user.theme as ThemePreference,
  };
}

export const GUEST: Actor = {
  id: 0,
  username: 'Guest',
  email: '',
  level: UserLevel.GUEST,
  locale: 'auto',
  theme: 'auto',
};

export const isLoggedIn = (actor: Actor) => actor.id !== 0;
export const isUser = (actor: Actor) => actor.level >= UserLevel.USER;
export const isAdmin = (actor: Actor) => actor.level >= UserLevel.ADMIN;

/**
 * Object-level access rule from the legacy system
 * (`User::testStisfyPermission`): the actor may access an object when they
 * own it, outrank its owner, or exceed the object's required level.
 *
 * An owner counts as at least an ordinary user: banning or unverifying an
 * author must not open their hidden objects to everyone above that level.
 */
export function satisfies(actor: Actor, owner: { id: number; level: number }, requiredLevel: number): boolean {
  return (
    (isLoggedIn(actor) && actor.id === owner.id) ||
    actor.level > Math.max(owner.level, UserLevel.USER) ||
    actor.level > requiredLevel
  );
}

export function requireLogin(actor: Actor): void {
  if (!isLoggedIn(actor)) throw new UnauthorizedError();
}

/** Logged in with a verified, non-banned account. */
export function requireUser(actor: Actor): void {
  requireLogin(actor);
  if (!isUser(actor)) throw new ForbiddenError('Your account is not allowed to do this');
}

export function requireAdmin(actor: Actor): void {
  requireLogin(actor);
  if (!isAdmin(actor)) throw new ForbiddenError('Administrator permission required');
}
