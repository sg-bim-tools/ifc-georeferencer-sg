import { useState } from "react";
import { Button } from "react-aria-components";
import { exclusive } from "../map-image";

interface SaveMapImageProps {
  /** Renders and downloads the PNG; reports its own errors. */
  onSave: () => Promise<void>;
}

/** Camera button: saves a high-resolution PNG of the map (map-image.ts).
 *  While saving it shows a spinner and ignores further clicks. */
export function SaveMapImage({ onSave }: SaveMapImageProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [run] = useState(() =>
    exclusive((save: () => Promise<void>) => save()),
  );

  return (
    <Button
      onPress={() => {
        void run(async () => {
          setIsBusy(true);
          try {
            await onSave();
          } finally {
            setIsBusy(false);
          }
        });
      }}
      aria-label="Save map image"
      isPending={isBusy}
      className="flex h-[29px] w-[29px] cursor-pointer items-center justify-center rounded-md bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 shadow-[0_0_0_2px_rgba(0,0,0,0.1)] dark:shadow-[0_0_0_2px_rgba(255,255,255,0.12)] outline-none transition-colors duration-150 data-hovered:bg-slate-100! dark:data-hovered:bg-slate-800! data-disabled:cursor-not-allowed data-disabled:opacity-50 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400"
    >
      <span title={isBusy ? "Saving map image…" : "Save map image (PNG)"}>
        {isBusy ? (
          <span
            aria-hidden
            className="block size-3 animate-spin rounded-full border-2 border-slate-300 border-t-accent-600 dark:border-slate-600 dark:border-t-accent-400"
          />
        ) : (
          <SimpleCameraIcon />
        )}
      </span>
    </Button>
  );
}

/** Plain outline camera (body, top bump, one lens), simpler than Radix's
 *  CameraIcon. */
function SimpleCameraIcon() {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 15 15"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.2}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2 5h2.5l1-1.5h4L10.5 5H13v7H2z" />
      <circle cx={7.5} cy={8.5} r={2} />
    </svg>
  );
}
