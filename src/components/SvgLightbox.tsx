import React, { useEffect } from 'react';
import { X, Maximize2 } from 'lucide-react';
import type { SvgFigure } from '../engine/types.ts';

interface FigureGridProps {
  figures: SvgFigure[];
  onOpen: (fig: SvgFigure) => void;
}

/**
 * Renders pure, engine-generated static SVG figures via Blob object URLs inside <img> tags
 * so zero raw HTML sinks (no dangerouslySetInnerHTML) are used anywhere in the UI.
 */
export const SafeSvgImage: React.FC<{ svg: string; alt: string; className?: string }> = ({
  svg,
  alt,
  className = 'w-full h-auto block',
}) => {
  const src = React.useMemo(() => {
    const withInk = svg.replace(/currentColor/g, '#4a504e');
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withInk)}`;
  }, [svg]);

  return <img src={src} alt={alt} className={className} />;
};

export const FigureGrid: React.FC<FigureGridProps> = ({ figures, onOpen }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
    {figures.map((fig) => (
      <figure
        key={fig.id}
        className="border border-line rounded-[6px] bg-surface overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-line">
          <span className="text-xs font-medium text-ink truncate">{fig.title}</span>
          <button
            type="button"
            onClick={() => onOpen(fig)}
            className="text-ink-muted hover:text-ink p-1 rounded-[4px] hover:bg-surface-2 transition-colors"
            aria-label={`Expand ${fig.title}`}
            title="Open lightbox"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onOpen(fig)}
          className="p-2.5 bg-surface hover:bg-surface-2/40 transition-colors text-left"
        >
          <SafeSvgImage svg={fig.svg} alt={fig.title} />
        </button>
        <figcaption className="px-3 py-2 border-t border-line bg-surface-2 text-[11px] text-ink-muted leading-snug mt-auto">
          {fig.caption}
        </figcaption>
      </figure>
    ))}
  </div>
);

interface SvgLightboxProps {
  figure: SvgFigure | null;
  onClose: () => void;
}

export const SvgLightbox: React.FC<SvgLightboxProps> = ({ figure, onClose }) => {
  useEffect(() => {
    if (!figure) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [figure, onClose]);

  if (!figure) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/55 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={figure.title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl border border-line rounded-[6px] bg-surface overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line">
          <h3 className="text-sm font-medium text-ink">{figure.title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[4px] border border-line text-ink-muted hover:text-ink hover:bg-surface-2"
            aria-label="Close lightbox"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 bg-surface">
          <SafeSvgImage svg={figure.svg} alt={figure.title} className="w-full max-h-[65vh] object-contain mx-auto" />
        </div>
        <div className="px-4 py-2.5 border-t border-line bg-surface-2 text-xs text-ink-muted">
          {figure.caption}
        </div>
      </div>
    </div>
  );
};
