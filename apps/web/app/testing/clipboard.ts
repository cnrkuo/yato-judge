import { onTestFinished } from 'vitest';

/**
 * Replaces `navigator.clipboard` for one test with the test's `writeText`
 * function, restoring the original descriptor when the test ends.
 */
export function stubClipboard(writeText: (text: string) => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText } as unknown as Clipboard,
  });
  onTestFinished(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
  });
}
