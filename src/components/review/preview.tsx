"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { FieldSource } from "@/lib/invoice";

export type PreviewBox = {
  id: string;
  label: string;
  source: FieldSource;
  lowConfidence: boolean;
};

export type PreviewPage = { index: number; src: string; aspect: number };

/**
 * The document pages with a box over every value the extractor read. The active box is
 * drawn strongly and scrolled into view; clicking any box focuses its form field.
 */
export function Preview({
  pages,
  boxes,
  activeId,
  onSelect,
}: {
  pages: PreviewPage[];
  boxes: PreviewBox[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  // Scrolls the preview only. scrollIntoView would also scroll the window, which on a phone, where the
  // form is below the preview, pulls the field being edited off the screen.
  useEffect(() => {
    const box = activeRef.current?.getBoundingClientRect();
    const view = scrollRef.current?.getBoundingClientRect();
    if (!box || !view) return;
    scrollRef.current?.scrollBy({
      left: box.left + box.width / 2 - (view.left + view.width / 2),
      top: box.top + box.height / 2 - (view.top + view.height / 2),
      behavior: "smooth",
    });
  }, [activeId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
        <p className="text-xs text-muted">
          {pages.length} page{pages.length === 1 ? "" : "s"} · click a box to edit its field
        </p>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))}
            className="rounded-md p-1.5 text-body hover:bg-sunken"
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="w-12 text-center text-xs text-muted tabular">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))}
            className="rounded-md p-1.5 text-body hover:bg-sunken"
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="flex-1 overflow-auto bg-sunken p-4"
        data-testid="preview-scroll"
        tabIndex={0}
        role="group"
        aria-label="Pages"
      >
        <div className="mx-auto space-y-4" style={{ width: `${zoom * 100}%`, maxWidth: zoom <= 1 ? 820 : undefined }}>
          {pages.map((page) => (
            <div
              key={page.index}
              className="relative overflow-hidden rounded-md bg-white shadow-card"
              style={{ aspectRatio: `1 / ${page.aspect}` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated page renders, not static assets */}
              <img
                src={page.src}
                alt={`Page ${page.index + 1} of the document`}
                className="absolute inset-0 h-full w-full select-none"
                draggable={false}
              />
              {boxes
                .filter((b) => b.source.page === page.index)
                .map((box) => {
                  const active = box.id === activeId;
                  const { x, y, w, h } = box.source.bbox;
                  return (
                    <div
                      key={box.id}
                      ref={active ? activeRef : undefined}
                      aria-hidden="true"
                      title={box.label}
                      data-box={box.id}
                      onClick={() => onSelect(box.id)}
                      className={cn(
                        "absolute cursor-pointer rounded-[3px] transition-colors",
                        active
                          ? "z-10 border-2 border-brand bg-brand/15 shadow-[0_0_0_4px_rgb(14_92_85_/_0.18)]"
                          : box.lowConfidence
                            ? "border border-dashed border-lark bg-lark/10 hover:bg-lark/25"
                            : "border border-brand/40 bg-brand/5 hover:bg-brand/15",
                      )}
                      style={{
                        left: `${(x - 0.004) * 100}%`,
                        top: `${(y - 0.003) * 100}%`,
                        width: `${(w + 0.008) * 100}%`,
                        height: `${(h + 0.006) * 100}%`,
                      }}
                    />
                  );
                })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
