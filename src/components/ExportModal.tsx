import React, { useMemo, useState } from 'react';
import { LayoutDocument, ZoneIntersection } from '../types/layout';
import {
  buildAiPatchPromptPacket,
  buildCompactBlueprintJson,
  buildFeatureMap,
  buildMarkdownSpec,
  buildSvgBlueprint,
  estimateTokens,
} from '../engine/featureMap';
import { RasterAnalysis } from '../engine/geometry';
import { exportBlueprintPngDataUrl } from './BlueprintCanvas';
import { downloadTextFile } from './FeatureMapView';
import { Check, Copy, Download, X } from 'lucide-react';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  analysis: RasterAnalysis;
  intersections: ZoneIntersection[];
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  doc,
  blueprints,
  analysis,
  intersections,
}) => {
  const [copied, setCopied] = useState<string | null>(null);

  const featureMapMin = useMemo(
    () => JSON.stringify(buildFeatureMap(doc, intersections, blueprints)),
    [blueprints, doc, intersections]
  );
  const patchPacket = useMemo(
    () => buildAiPatchPromptPacket(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const markdownSpec = useMemo(
    () => buildMarkdownSpec(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const compactJson = useMemo(
    () => buildCompactBlueprintJson(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );

  if (!open) return null;

  const slug =
    doc.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'layout';

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(id);
    setTimeout(() => setCopied(null), 1600);
  };

  const rows = [
    {
      id: 'feature-map',
      title: 'Low-Token Feature Map JSON',
      meta: `~${estimateTokens(featureMapMin)} tokens · zone bounds, intersections, item IDs & patch grammar`,
      onCopy: () => copyText('feature-map', featureMapMin),
      onDownload: () =>
        downloadTextFile(`${slug}.feature-map.json`, featureMapMin, 'application/json'),
    },
    {
      id: 'patch-packet',
      title: 'AI Edit Prompt Packet',
      meta: `~${estimateTokens(patchPacket)} tokens · instructs your coding AI to reply with micro-patches only`,
      onCopy: () => copyText('patch-packet', patchPacket),
      onDownload: () => downloadTextFile(`${slug}.ai-patch-prompt.txt`, patchPacket, 'text/plain'),
    },
    {
      id: 'markdown',
      title: 'Full Level Specification (Markdown + ASCII Map)',
      meta: `~${estimateTokens(markdownSpec)} tokens · complete 640×360 GDD with spatial ASCII projection`,
      onCopy: () => copyText('markdown', markdownSpec),
      onDownload: () => downloadTextFile(`${slug}.spec.md`, markdownSpec, 'text/markdown'),
    },
    {
      id: 'compact-json',
      title: 'Compact Blueprint JSON (Re-importable)',
      meta: `~${estimateTokens(compactJson)} tokens · lossless coordinates, vertices & item manifests`,
      onCopy: () => copyText('compact-json', compactJson),
      onDownload: () =>
        downloadTextFile(`${slug}.blueprint.json`, compactJson, 'application/json'),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-base font-semibold text-slate-900">
              Export Blueprint &amp; AI Feature Map
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {doc.title} · 640×360px · {doc.zones.length} zones
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {rows.map((row) => (
            <div
              key={row.id}
              className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900">{row.title}</div>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                  {row.meta}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={row.onCopy}
                  className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors flex items-center gap-1 whitespace-nowrap"
                >
                  {copied === row.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === row.id ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={row.onDownload}
                  aria-label={`Download ${row.title}`}
                  className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-600">Visual blueprint outlines</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(`${slug}.outline.svg`, buildSvgBlueprint(doc), 'image/svg+xml')
              }
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Download SVG
            </button>
            <button
              type="button"
              onClick={() => {
                const url = exportBlueprintPngDataUrl(doc, analysis, 'paper', 2, true);
                if (!url) return;
                const a = document.createElement('a');
                a.href = url;
                a.download = `${slug}.outline-only.png`;
                a.click();
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Outline PNG
            </button>
            <button
              type="button"
              onClick={() => {
                const url = exportBlueprintPngDataUrl(doc, analysis, 'paper', 2, false);
                if (!url) return;
                const a = document.createElement('a');
                a.href = url;
                a.download = `${slug}.640x360.png`;
                a.click();
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Draft PNG (2×)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
