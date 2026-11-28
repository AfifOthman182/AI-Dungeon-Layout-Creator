import React, { useMemo, useState } from 'react';
import { LayoutDocument, ZoneIntersection } from '../types/layout';
import { buildAiPatchPromptPacket, estimateTokens } from '../engine/featureMap';
import { buildSamplePatches, previewAndApplyPatch } from '../engine/patchEngine';
import { ArrowRight, Check, Copy, Play, Undo2, AlertCircle } from 'lucide-react';

interface AiPatchViewProps {
  doc: LayoutDocument;
  blueprints: LayoutDocument[];
  intersections: ZoneIntersection[];
  onApplyDocument: (nextDoc: LayoutDocument) => void;
  canUndo: boolean;
  onUndo: () => void;
  onGoToBlueprint: () => void;
}

export const AiPatchView: React.FC<AiPatchViewProps> = ({
  doc,
  blueprints,
  intersections,
  onApplyDocument,
  canUndo,
  onUndo,
  onGoToBlueprint,
}) => {
  const samplePatches = useMemo(() => buildSamplePatches(doc), [doc]);
  const [patchInput, setPatchInput] = useState<string>(() => samplePatches[0]?.json ?? '[]');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const promptPacket = useMemo(
    () => buildAiPatchPromptPacket(doc, intersections, blueprints),
    [blueprints, doc, intersections]
  );
  const promptTokens = estimateTokens(promptPacket);
  const patchTokens = estimateTokens(patchInput);

  const execution = useMemo(
    () => previewAndApplyPatch(doc, patchInput, blueprints),
    [blueprints, doc, patchInput]
  );

  const handleCopyPacket = async () => {
    try {
      await navigator.clipboard.writeText(promptPacket);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = promptPacket;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleApply = () => {
    if (!execution.valid) return;
    onApplyDocument(execution.nextDoc);
    setAppliedBanner(
      `Applied ${execution.appliedCount} patch operation${execution.appliedCount === 1 ? '' : 's'} to "${execution.nextDoc.title}".`
    );
  };

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-8 space-y-8">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI Micro-Patch Console
          </h1>
          <p className="text-sm text-slate-600">
            Let your external coding AI modify this 640×360 blueprint using compact operation diffs instead of rewriting the whole layout file. Copy the Feature Map packet on the left, then paste the AI’s JSON patch on the right.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo Last Edit</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoToBlueprint}
            className="px-3 py-2 text-xs font-medium text-blue-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Inspect on Canvas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {appliedBanner && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{appliedBanner}</span>
          </div>
          <button
            type="button"
            onClick={onGoToBlueprint}
            className="font-medium text-emerald-800 hover:underline whitespace-nowrap"
          >
            View Updated Outline
          </button>
        </div>
      )}

      {/* Two-Column Workflow */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Step 1: Give AI the Feature Map + Patch Grammar */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">01. Copy Context for Your AI</h2>
              <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                ~{promptTokens.toLocaleString()} tokens total
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyPacket}
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPrompt ? 'Copied' : 'Copy Packet'}</span>
            </button>
          </div>

          <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-700 bg-slate-50/70 max-h-[360px] overflow-auto whitespace-pre-wrap break-all">
            {promptPacket}
          </pre>

          <div className="p-4 border-t border-slate-200 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">Try a Sample AI Patch</h3>
            <div className="space-y-2">
              {samplePatches.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setPatchInput(sample.json);
                    setAppliedBanner(null);
                  }}
                  className="w-full text-left p-2.5 rounded-md border border-slate-200 hover:border-blue-400 hover:bg-slate-50 transition-colors"
                >
                  <div className="text-xs font-medium text-slate-900">{sample.label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{sample.description}</div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Step 2: Paste & Validate AI Patch */}
        <section className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">02. Paste AI Patch JSON</h2>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Patch size: ~{patchTokens} tokens · supports markdown code fences
                </div>
              </div>
              <button
                type="button"
                onClick={handleApply}
                disabled={!execution.valid}
                className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Apply Patch ({execution.appliedCount})</span>
              </button>
            </div>

            <textarea
              rows={12}
              value={patchInput}
              onChange={(e) => {
                setPatchInput(e.target.value);
                setAppliedBanner(null);
              }}
              spellCheck={false}
              placeholder='[{"op":"move_zone","id":"Z1","dx":16,"dy":0}]'
              className="w-full p-4 font-mono text-xs leading-relaxed text-slate-900 bg-slate-50/50 focus:bg-white focus:outline-none resize-y"
            />
          </div>

          {/* Live Validation & Diff Preview */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Live Diff Preview</h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {execution.parseError
                  ? 'Parse error'
                  : `${execution.appliedCount} ready · ${execution.errorCount} errors`}
              </span>
            </div>

            {execution.parseError ? (
              <div className="p-4 flex items-start gap-2 text-xs text-red-700 bg-red-50/50">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{execution.parseError}</span>
              </div>
            ) : execution.preview.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">No operations in array.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {execution.preview.map((line) => (
                  <div
                    key={line.index}
                    className={`px-4 py-2.5 text-xs flex items-start justify-between gap-3 ${
                      line.status === 'error' ? 'bg-red-50/60' : ''
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-slate-400">#{line.index + 1}</span>
                        <span className="font-semibold text-slate-800">{line.op}</span>
                        <span className="text-blue-700">{line.target}</span>
                      </div>
                      <div className="text-slate-700">{line.description}</div>
                      {line.error && <div className="text-red-700 font-medium">{line.error}</div>}
                    </div>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        line.status === 'ok' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {line.status === 'ok' ? 'Valid' : 'Error'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
