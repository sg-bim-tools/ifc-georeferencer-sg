// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { QuestionMarkCircledIcon } from "@radix-ui/react-icons";
import type { ReactNode } from "react";
import { HELP_BUTTON } from "../ui-classes";
import {
  Button,
  Dialog,
  DialogTrigger,
  OverlayArrow,
  Popover,
} from "react-aria-components";

interface CardHelpButtonProps {
  label: string;
  children: ReactNode;
}

export function CardHelpButton({ label, children }: CardHelpButtonProps) {
  return (
    <DialogTrigger>
      <Button
        aria-label={label}
        className={`relative flex size-5 ${HELP_BUTTON} before:absolute before:-inset-y-2 before:-left-2 before:right-0 before:content-[''] data-pressed:scale-[0.96]`}
      >
        <QuestionMarkCircledIcon />
      </Button>

      <Popover
        placement="top start"
        offset={8}
        className="motion-popover group max-w-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300 shadow-md outline-none"
      >
        <OverlayArrow>
          <svg
            viewBox="0 0 12 6"
            width={12}
            height={6}
            className="block fill-white dark:fill-slate-900 stroke-slate-200 dark:stroke-slate-700 group-data-[placement=top]:rotate-180 group-data-[placement=left]:rotate-90 group-data-[placement=right]:-rotate-90"
          >
            <path d="M0 6 L6 0 L12 6" />
          </svg>
        </OverlayArrow>

        <Dialog className="space-y-2 outline-none">{children}</Dialog>
      </Popover>
    </DialogTrigger>
  );
}
