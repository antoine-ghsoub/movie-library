/**
 * Class strings shared by the Radix-based primitives. Enter and exit animations come from
 * tw-animate-css and are prefixed with `motion-safe:`, so they only run when the user has not
 * asked for reduced motion (Radix then unmounts the element immediately). `overlay-motion`
 * (global.css) gives them all the same motion tokens.
 */

/** Dimmed backdrop behind dialogs and sheets. */
export const overlayClasses = [
  'fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] overlay-motion',
  'motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0',
  'motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0',
].join(' ');

/** Floating panels anchored to a trigger: menus, popovers, select lists, tooltips. */
export const floatingMotionClasses = [
  'overlay-motion',
  'motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-95',
  'motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out-0 motion-safe:data-[state=closed]:zoom-out-95',
  'motion-safe:data-[side=bottom]:slide-in-from-top-2 motion-safe:data-[side=top]:slide-in-from-bottom-2',
  'motion-safe:data-[side=left]:slide-in-from-right-2 motion-safe:data-[side=right]:slide-in-from-left-2',
].join(' ');

/** Surface of a floating panel. */
export const floatingSurfaceClasses =
  'rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay';

/** A row inside a menu, select or command list. */
export const menuItemClasses = [
  'relative flex cursor-default items-center gap-2 rounded-md px-2.5 py-2 text-sm select-none',
  'data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
  'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
].join(' ');
