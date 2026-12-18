/**
 * Shows a toast from code in the first download (shell, session) without pulling sonner into
 * it: the library loads on first use. Lazy pages can simply `import { toast } from 'sonner'`.
 */
export function showToast(
  kind: 'message' | 'success' | 'error',
  title: string,
  options: { description?: string } = {},
): void {
  void import('sonner').then(({ toast }) => {
    if (kind === 'message') toast(title, options);
    else toast[kind](title, options);
  });
}
