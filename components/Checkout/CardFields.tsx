"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CARD_FIELDS, loadCardForm, type CardErrors, type CardField, type CardForm, type CloverSettings } from "./clover-sdk";

/**
 * Frames around Clover's own inputs. What the shopper types goes straight to Clover; this page only
 * ever sees whether a field is valid.
 */
export function CardFields({
  settings,
  errors,
  onErrors,
  onReady,
}: {
  settings: CloverSettings;
  errors: CardErrors;
  onErrors: (update: (current: CardErrors) => CardErrors) => void;
  onReady: (form: CardForm | null) => void;
}) {
  const noticeRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [focused, setFocused] = useState<CardField | null>(null);
  const reportErrors = useEffectEvent(onErrors);
  const reportReady = useEffectEvent(onReady);
  const getSettings = useEffectEvent(() => settings);

  useEffect(() => {
    let left = false;
    loadCardForm(getSettings())
      .then((form) => {
        if (left) return;
        form.mount(
          (state) =>
            reportErrors((current) => {
              const next = { ...current };
              for (const { type } of CARD_FIELDS) {
                const field = state[type];
                if (!field?.touched) continue;
                if (field.error) next[type] = field.error;
                else delete next[type];
              }
              return next;
            }),
          setFocused,
        );
        if (form.notice) noticeRef.current?.append(form.notice);
        reportReady(form);
      })
      .catch((err) => {
        console.error("[checkout]", err);
        if (!left) setFailed(true);
      });
    return () => {
      left = true;
      reportReady(null);
    };
  }, []);

  if (failed) {
    return (
      <p role="alert" className="border border-tomato-red bg-cream-high px-4 py-3 font-body text-sm text-ink">
        The card form didn&apos;t load. Refresh the page, and turn off any ad blocker for this site if it happens again.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {CARD_FIELDS.map(({ type, id, label }) => (
          <div key={type} className={`flex flex-col gap-1.5 ${type === "CARD_NUMBER" ? "col-span-2 sm:col-span-3" : ""} ${type === "CARD_POSTAL_CODE" ? "col-span-2 sm:col-span-1" : ""}`}>
            <span className="font-body text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</span>
            <div
              id={id}
              className={`h-12 overflow-hidden border bg-cream px-3 ${errors[type] ? "border-tomato-red" : "border-line"} ${focused === type ? "outline-[2.5px] outline-offset-3 outline-teal" : ""}`}
            />
            {errors[type] && (
              <p role="alert" className="font-body text-xs font-semibold text-tomato-red">
                {errors[type]}
              </p>
            )}
          </div>
        ))}
      </div>
      <div ref={noticeRef} className="clover-notice" />
    </div>
  );
}
