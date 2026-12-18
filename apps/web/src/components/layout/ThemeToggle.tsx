import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/lib/theme';

/**
 * Header toggle between the light and dark themes. Until it is first pressed the app follows
 * the system setting; after that the choice is saved in this browser.
 * A toggle button: the name stays "Dark theme" and `aria-pressed` says whether it is on.
 */
export function ThemeToggle() {
  const { resolvedTheme, setPreference } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const Icon = isDark ? Moon : Sun;

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Dark theme"
      aria-pressed={isDark}
      title={isDark ? 'Switch to the light theme' : 'Switch to the dark theme'}
      onClick={() => setPreference(isDark ? 'light' : 'dark')}
    >
      <Icon className="size-5" aria-hidden />
    </Button>
  );
}
