// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import {
  GitHubLogoIcon,
  Half2Icon,
  QuestionMarkCircledIcon,
  UploadIcon,
} from "@radix-ui/react-icons";
import { FileTrigger, ToggleButton } from "react-aria-components";
import { REPO_URL, UPSTREAM_URL } from "#lib/repo";
import { toggledTheme } from "#lib/theme";
import { useTheme } from "#lib/use-theme";
import { Button } from "./input/button";
import { HELP_BUTTON, LINK } from "./ui-classes";

const style = { gridArea: "header" };

interface HeaderProps {
  filename: string | null;
  isLoading: boolean;
  onFile: (file: File) => void;
  isGuideOpen: boolean;
  onToggleGuide: (next: boolean) => void;
}

export function Header({
  filename,
  isLoading,
  onFile,
  isGuideOpen,
  onToggleGuide,
}: HeaderProps) {
  return (
    <header
      style={style}
      className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-3"
    >
      <div>
        <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          IFC Georeferencer SG
        </h1>

        {filename ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            File: {filename}
          </p>
        ) : (
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Based on{" "}
            <a
              href={UPSTREAM_URL}
              target="_blank"
              rel="noreferrer noopener"
              className={LINK}
            >
              IFC Georeferencer
            </a>
            {" by "}
            <a
              href="https://bedrock.engineer"
              target="_blank"
              rel="noreferrer noopener"
              className={LINK}
            >
              Bedrock.engineer
            </a>
            {" for "}
            <a
              href="https://www.buildingsmart.nl"
              target="_blank"
              rel="noreferrer noopener"
              className={LINK}
            >
              buildingSMART NL
            </a>
          </p>
        )}
      </div>

      <div className="flex items-center gap-1">
        <ThemeToggle />

        <ToggleButton
          isSelected={isGuideOpen}
          onChange={onToggleGuide}
          aria-label="User guide"
          aria-controls="user-guide-drawer"
          className={`flex size-8 ${HELP_BUTTON} data-selected:bg-accent-50 dark:data-selected:bg-accent-950/40 data-selected:text-accent-700 dark:data-selected:text-accent-400`}
        >
          <QuestionMarkCircledIcon />
        </ToggleButton>

        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer noopener"
          aria-label="GitHub repository"
          className="flex size-8 items-center justify-center rounded-md text-slate-500 dark:text-slate-400 outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 focus-visible:ring-2 focus-visible:ring-accent-600 dark:focus-visible:ring-accent-400"
        >
          <GitHubLogoIcon />
        </a>

        <FileTrigger
          acceptedFileTypes={[".ifc"]}
          onSelect={(files) => {
            const f = files ? files[0] : undefined;
            if (f) {
              onFile(f);
            }
          }}
        >
          {/* Off while a file loads: a second open would mix two models. */}
          <Button
            variant="secondary"
            size="md"
            className="ml-2"
            isDisabled={isLoading}
          >
            <UploadIcon />
            {filename ? "Load different IFC file" : "Load IFC file"}
          </Button>
        </FileTrigger>
      </div>
    </header>
  );
}

/** One click flips light/dark; until then the app follows the OS. A toggle,
 *  not a menu; one plain half-circle icon. */
function ThemeToggle() {
  const { resolved, setPreference } = useTheme();
  const isDark = resolved === "dark";

  return (
    <ToggleButton
      isSelected={isDark}
      onChange={() => {
        setPreference(toggledTheme(resolved));
      }}
      aria-label="Dark theme"
      className="flex size-8 cursor-pointer items-center justify-center rounded-md text-slate-500 dark:text-slate-400 outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 data-pressed:bg-slate-100 dark:data-pressed:bg-slate-800"
    >
      {/* Half-turn on each flip: the filled half swaps sides (200 ms;
          instant under reduced motion via the global rule). */}
      <Half2Icon
        aria-hidden
        className={`transition-transform duration-200 ease-out ${isDark ? "rotate-180" : ""}`}
      />
    </ToggleButton>
  );
}
