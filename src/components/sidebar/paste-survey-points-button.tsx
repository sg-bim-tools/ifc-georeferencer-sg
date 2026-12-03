// Modified from IFC Georeferencer by Bedrock.engineer (Apache-2.0) for IFC Georeferencer SG, 2026. See NOTICE.
import { useState } from "react";
import {
  Dialog,
  DialogTrigger,
  Heading,
  Label,
  Modal,
  ModalOverlay,
  TextArea,
  TextField,
} from "react-aria-components";
import { ClipboardIcon } from "@radix-ui/react-icons";
import { Button } from "../input/button";
import { FIELD_LABEL } from "../ui-classes";
import {
  parseSurveyPointPaste,
  type ParsedPointRow,
  type PasteParseError,
  type PasteParseSuccess,
  type RowIssue,
} from "#modules/helmert/survey-point-paste";

interface PasteSurveyPointsButtonProps {
  currentPointCount: number;
  onReplace: (rows: Array<ParsedPointRow>) => void;
}

/**
 * Icon button + modal dialog for bulk-pasting survey points from the
 * clipboard. Replaces the entire points grid on commit — the row-level
 * preview is the safety net against unintended overwrites.
 */
export function PasteSurveyPointsButton({
  currentPointCount,
  onReplace,
}: PasteSurveyPointsButtonProps) {
  return (
    <DialogTrigger>
      <Button
        variant="secondary"
        size="sm"
        aria-label="Paste survey points from clipboard"
      >
        <ClipboardIcon />
      </Button>

      <ModalOverlay
        isDismissable
        className="motion-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      >
        <Modal className="motion-modal w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 shadow-xl outline-none">
          <Dialog className="space-y-3 p-4 outline-none">
            {({ close }) => (
              <PasteDialogBody
                currentPointCount={currentPointCount}
                onReplace={(rows) => {
                  onReplace(rows);
                  close();
                }}
                onCancel={close}
              />
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
}

interface PasteDialogBodyProps {
  currentPointCount: number;
  onReplace: (rows: Array<ParsedPointRow>) => void;
  onCancel: () => void;
}

function PasteDialogBody({
  currentPointCount,
  onReplace,
  onCancel,
}: PasteDialogBodyProps) {
  const [text, setText] = useState("");
  const trimmed = text.trim();
  const parsed = trimmed.length === 0 ? null : parseSurveyPointPaste(text);

  const rows = parsed?.isOk() ? parsed.value.rows : [];
  const canCommit = rows.length > 0;

  return (
    <>
      <Heading slot="title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
        Paste survey points
      </Heading>

      <p className="text-xs text-slate-600 dark:text-slate-400">
        Six values per row: engineering <span className="font-mono">X Y Z</span>
        , then projected <span className="font-mono">X Y Z</span>. Tab, comma,
        semicolon, or whitespace between values. Decimal separator must be{" "}
        <span className="font-mono">.</span>
      </p>

      <TextField value={text} onChange={setText}>
        <Label className={`block ${FIELD_LABEL}`}>
          Clipboard
        </Label>

        <TextArea
          rows={6}
          placeholder={EXAMPLE_PLACEHOLDER}
          className="mt-1 block w-full resize-y rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-accent-600 dark:focus:border-accent-400 focus:ring-1 focus:ring-accent-600 dark:focus:ring-accent-400"
        />
      </TextField>

      <PasteParseStatus parsed={parsed} currentPointCount={currentPointCount} />

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button variant="ghost" size="sm" onPress={onCancel}>
          Cancel
        </Button>

        <Button
          variant="primary"
          size="sm"
          isDisabled={!canCommit}
          onPress={() => {
            if (parsed?.isOk()) {
              onReplace(parsed.value.rows);
            }
          }}
        >
          {canCommit
            ? `Replace with ${rows.length} ${rows.length === 1 ? "point" : "points"}`
            : "Replace"}
        </Button>
      </div>
    </>
  );
}

interface PasteParseStatusProps {
  parsed: ReturnType<typeof parseSurveyPointPaste> | null;
  currentPointCount: number;
}

function PasteParseStatus({
  parsed,
  currentPointCount,
}: PasteParseStatusProps) {
  if (parsed === null) {
    return (
      <p className="text-xs text-slate-400 dark:text-slate-500">
        Waiting for paste, example rows shown above.
      </p>
    );
  }

  if (parsed.isErr()) {
    return <ErrorSummary error={parsed.error} />;
  }

  return (
    <SuccessSummary
      success={parsed.value}
      currentPointCount={currentPointCount}
    />
  );
}

interface SuccessSummaryProps {
  success: PasteParseSuccess;
  currentPointCount: number;
}

function SuccessSummary({ success, currentPointCount }: SuccessSummaryProps) {
  const { rows, issues, skippedHeader } = success;
  const pointWord = rows.length === 1 ? "point" : "points";
  const currentWord = currentPointCount === 1 ? "point" : "points";

  return (
    <div className="space-y-1 rounded-md border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950/40 p-2 text-xs">
      <p className="font-medium text-green-800 dark:text-green-200">
        {rows.length} {pointWord} parsed. Will replace current{" "}
        {currentPointCount} {currentWord}.
      </p>

      {skippedHeader && (
        <p className="text-green-700 dark:text-green-400">
          Line 1 looked like a header — skipped.
        </p>
      )}
      {issues.length > 0 && <IssueList issues={issues} />}
    </div>
  );
}

interface ErrorSummaryProps {
  error: PasteParseError;
}

function ErrorSummary({ error }: ErrorSummaryProps) {
  return (
    <div className="space-y-1 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-2 text-xs">
      <p className="font-medium text-amber-800 dark:text-amber-200">
        {error.kind === "empty"
          ? "No data rows to import."
          : "No rows could be parsed."}
      </p>

      {error.issues.length > 0 && <IssueList issues={error.issues} />}
    </div>
  );
}

interface IssueListProps {
  issues: Array<RowIssue>;
}

function IssueList({ issues }: IssueListProps) {
  return (
    <ul className="space-y-0.5 text-amber-700 dark:text-amber-300">
      {issues.map((issue) => (
        <li key={issue.lineNumber}>
          Line {issue.lineNumber} — {issue.reason}
        </li>
      ))}
    </ul>
  );
}

const EXAMPLE_PLACEHOLDER = `0.000\t0.000\t0.000\t90809.430\t435447.717\t3.514
40.000\t0.000\t0.000\t90849.209\t435451.729\t3.494
40.000\t25.000\t0.000\t90846.740\t435476.596\t3.521`;
