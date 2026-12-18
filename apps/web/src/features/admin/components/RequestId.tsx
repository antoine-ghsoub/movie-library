import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * The first 8 characters of a request id, which match the server's log line; the full id
 * shows on hover and on keyboard focus, and screen readers hear it as the description.
 */
export function RequestId({ id }: { id: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          // 24 px high: the minimum target size, since it is not inline in a sentence.
          className="inline-flex min-h-6 items-center rounded-sm font-mono text-xs underline decoration-dotted underline-offset-4"
        >
          {id.slice(0, 8)}
          <span className="sr-only">, request id</span>
        </button>
      </TooltipTrigger>
      <TooltipContent className="font-mono">{id}</TooltipContent>
    </Tooltip>
  );
}
