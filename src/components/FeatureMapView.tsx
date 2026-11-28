import React, { useMemo, useState } from 'react';
import { LayoutDocument, ZoneIntersection } from '../types/layout';
import {
  buildCompactBlueprintJson,
  buildFeatureMap,
  buildMarkdownSpec,
  buildSvgBlueprint,
  estimateTokens,
  parseImportedBlueprint,
} from '../engine/featureMap';
import { RasterAnalysis, generateAsciiMap } from '../engine/geometry';
import { exportBlueprintPngDataUrl } from './BlueprintCanvas';
import { Check, Copy, Download, Upload } from 'lucide-react';

interface FeatureMapViewProps {
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  analysis: RasterAnalysis;
  intersections: ZoneIntersection[];
  onImportDocument: (doc: LayoutDocument) => void;
}

type FormatTab = 'feature-map' | 'markdown' | 'compact-json' | 'svg';

export function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const FeatureMapView: React.FC<FeatureMapViewProps> = ({
  doc,
  blueprints,
  analysis,
  intersections,
  onImportDocument,
}) => {
  const [format, setFormat] = useState<FormatTab>('feature-map');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const featureMapObj = useMemo(
    () => buildFeatureMap(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const featureMapMinified = useMemo(() => JSON.stringify(featureMapObj), [featureMapObj]);
  const featureMapPretty = useMemo(() => JSON.stringify(featureMapObj, null, 2), [featureMapObj]);
  const compactJson = useMemo(
    () => buildCompactBlueprintJson(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const markdownSpec = useMemo(
    () => buildMarkdownSpec(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const svgSpec = useMemo(() => buildSvgBlueprint(doc), [doc]);
  const asciiMap = useMemo(() => generateAsciiMap(doc.zones, 64, 22), [doc.zones]);
  const verboseDocJson = useMemo(() => JSON.stringify(doc, null, 2), [doc]);

  const featureTokens = estimateTokens(featureMapMinified);
  const compactTokens = estimateTokens(compactJson);
  const markdownTokens = estimateTokens(markdownSpec);
  const verboseTokens = estimateTokens(verboseDocJson);
  const savedPct = Math.max(0, Math.round((1 - featureTokens / Math.max(1, verboseTokens)) * 100));

  const activeContent =
    format === 'feature-map'
      ? featureMapPretty
      : format === 'markdown'
      ? markdownSpec
      : format === 'compact-json'
      ? compactJson
      : svgSpec;

  const activeCopyContent = format === 'feature-map' ? featureMapMinified : activeContent;

  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'layout';

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Fallback copy if clipboard restricted
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleDownloadActive = () => {
    if (format === 'feature-map') {
      downloadTextFile(`${slug}.feature-map.json`, featureMapMinified, 'application/json');
    } else if (format === 'markdown') {
      downloadTextFile(`${slug}.spec.md`, markdownSpec, 'text/markdown');
    } else if (format === 'compact-json') {
      downloadTextFile(`${slug}.blueprint.json`, compactJson, 'application/json');
    } else {
      downloadTextFile(`${slug}.outline.svg`, svgSpec, 'image/svg+xml');
    }
  };

  const handleDownloadPng = () => {
    const dataUrl = exportBlueprintPngDataUrl(doc, analysis, 'paper', 2);
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${slug}.640x360.png`;
    a.click();
  };

  const handleImportSubmit = () => {
    const res = parseImportedBlueprint(importRaw);
    if (res.error || !res.doc) {
      setImportError(res.error ?? 'Could not parse JSON.');
      return;
    }
    setImportError(null);
    onImportDocument(res.doc);
    setImportRaw('');
    setImportOpen(false);
  };

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      {/* Header & Token Budget Summary */}
      <section className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI Feature Map &amp; Token-Efficient Exports
          </h1>
          <p className="text-sm text-slate-600">
            Give your game-building AI a compact spatial index of all zones, pixel bounds, intersections, and item IDs so it can read or edit the 640×360 blueprint without consuming full-file token budgets.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PNG</span>
          </button>
        </div>
      </section>

      {/* Optional Import Drawer */}
      {importOpen && (
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Import Blueprint JSON</h2>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <textarea
            rows={5}
            value={importRaw}
            onChange={(e) => setImportRaw(e.target.value)}
            placeholder="Paste exported Gridline compact JSON here..."
            className="w-full p-3 font-mono text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-blue-500"
          />
          {importError && <p className="text-xs text-red-600">{importError}</p>}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleImportSubmit}
              className="px-4 py-2 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              Load Blueprint
            </button>
          </div>
        </section>
      )}

      {/* Token Economy Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Feature Map (Minified)</div>
          <div className="text-xl font-semibold text-blue-700 font-mono tabular-nums mt-1">
            ~{featureTokens.toLocaleString()} tok
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {savedPct}% smaller than raw JSON
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Compact Blueprint JSON</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            ~{compactTokens.toLocaleString()} tok
          </div>
          <div className="text-xs text-slate-500 mt-1">Lossless full schema</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Markdown + ASCII Prompt</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            ~{markdownTokens.toLocaleString()} tok
          </div>
          <div className="text-xs text-slate-500 mt-1">Human + LLM readable</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Indexed Addressable Keys</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {doc.zones.length} Z · {doc.zones.reduce((s, z) => s + z.items.length, 0)} I
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {intersections.length} intersection links
          </div>
        </div>
      </section>

      {/* Main Inspector Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Code & Spec Output */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['feature-map', 'Feature Map'],
                  ['markdown', 'AI Markdown'],
                  ['compact-json', 'Compact JSON'],
                  ['svg', 'SVG Outline'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormat(id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    format === id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(format, activeCopyContent)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedKey === format ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{format === 'feature-map' ? 'Copy Minified' : 'Copy'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadActive}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors flex items-center gap-1 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>

          <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-slate-800 bg-slate-50/70 overflow-auto max-h-[540px] whitespace-pre-wrap break-words">
            {activeContent}
          </pre>
        </div>

        {/* Right: ASCII Spatial Projection + Quick Address Index */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">
                ASCII Spatial Map (Text-Only LLM Vision)
              </h2>
              <button
                type="button"
                onClick={() => handleCopy('ascii', asciiMap)}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 flex items-center gap-1 whitespace-nowrap"
              >
                {copiedKey === 'ascii' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'ascii' ? 'Copied' : 'Copy ASCII'}</span>
              </button>
            </div>
            <pre className="p-3.5 text-[9.5px] leading-[1.15] font-mono text-slate-800 bg-slate-50 overflow-x-auto">
              {asciiMap}
            </pre>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200">
              <h2 className="text-xs font-semibold text-slate-900">
                Addressable Zone Index
              </h2>
            </div>
            <div className="divide-y divide-slate-100 max-h-[260px] overflow-y-auto">
              {featureMapObj.zones.map((z) => (
                <div key={z.id} className="px-4 py-2.5 text-xs flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">
                      <span className="font-mono font-semibold text-blue-700 mr-1.5">{z.id}</span>
                      {z.n}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                      [{z.b.join(',')}] · {z.m} · links: {z.links.length ? z.links.join(',') : 'none'}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                    {z.items.length} items
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
