// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { Button } from "react-aria-components";
import { EnterFullScreenIcon } from "@radix-ui/react-icons";

interface ZoomToModelProps {
  isDisabled: boolean;
  onPress: () => void;
}

/**
 * Re-frames the map around the IFC footprint / reference point. Same
 * framing logic as the initial load — useful after the user has panned
 * or zoomed away while editing parameters.
 */
export function ZoomToModel({ isDisabled, onPress }: ZoomToModelProps) {
  return (
    <Button
      onPress={onPress}
      isDisabled={isDisabled}
      aria-label="Zoom to model"
      className="flex h-[29px] w-[29px] cursor-pointer items-center justify-center rounded-md bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 shadow-[0_0_0_2px_rgba(0,0,0,0.1)] dark:shadow-[0_0_0_2px_rgba(255,255,255,0.12)] outline-none transition-colors duration-150 data-hovered:bg-slate-100! dark:data-hovered:bg-slate-800! data-disabled:cursor-not-allowed data-disabled:opacity-50 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400"
    >
      <span title="Zoom to model">
        <EnterFullScreenIcon />
      </span>
    </Button>
  );
}
