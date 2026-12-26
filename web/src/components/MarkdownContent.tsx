import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { renderMermaidSVG, type RenderOptions } from 'beautiful-mermaid';
import { renderMarkdown } from '../utils/markdown';
import { useTheme, type ThemeMode } from '../utils/theme';
import { LightboxDialog } from './ImageLightbox';

const LOCAL_SANS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const LOCAL_MONO = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const TOP_LEVEL_LR_RE = /^(\s*(?:%%[^\n]*\n\s*)*)(flowchart|graph)([ \t]+)(LR|RL)\b/i;

const PALETTES: Record<ThemeMode, { bg: string; fg: string; surface: string; sec: string; border: string; tertBorder: string; line: string; accent: string }> = {
  light: { bg: '#F7F7F5', fg: '#18181B', surface: '#FFFFFF', sec: '#F4F4F5', border: '#E4E4E7', tertBorder: '#E5E5E5', line: '#71717A', accent: '#6366F1' },
  dark: { bg: '#222228', fg: '#F4F4F6', surface: '#1B1B1F', sec: '#27272E', border: '#3A3A44', tertBorder: '#303038', line: '#A1A1AA', accent: '#818CF8' },
};

interface RenderedDiagram {
  svg: string; rawBeautifulSvg?: string; engine: 'beautiful' | 'mermaid'; width: number | null; height: number | null;
}

function getBeautifulOptions(theme: ThemeMode): RenderOptions {
  const p = PALETTES[theme];
  return { bg: p.bg, fg: p.fg, surface: p.surface, border: p.border, line: p.line, muted: p.line, accent: p.accent, padding: 28, nodeSpacing: 28, layerSpacing: 44, transparent: true };
}

function parseSvgDimensions(svg: string): { width: number | null; height: number | null } {
  const vb = svg.match(/viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
  const w = Number.parseFloat(vb?.[1] ?? svg.match(/\bwidth=["']([\d.]+)(?:px)?["']/i)?.[1] ?? '');
  const h = Number.parseFloat(vb?.[2] ?? svg.match(/\bheight=["']([\d.]+)(?:px)?["']/i)?.[1] ?? '');
  return { width: w > 0 ? Math.round(w) : null, height: h > 0 ? Math.round(h) : null };
}

function postProcessBeautifulSvg(rawSvg: string, scopeId: string) {
  const dims = parseSvgDimensions(rawSvg);
  let out = rawSvg
    .replace(/<svg\b/, `<svg data-bm-id="${scopeId}"`)
    .replace(/<style>([\s\S]*?)<\/style>/, (_, css: string) => `<style>\n${css
      .replace(/@import\s+url\([^)]*\);\s*/gi, '')
      .replace(/^\s*text\s*\{[^}]*\}/gm, `  svg[data-bm-id="${scopeId}"] text { font-family: ${LOCAL_SANS}; }`)
      .replace(/^\s*\.mono\s*\{[^}]*\}/gm, `  svg[data-bm-id="${scopeId}"] .mono { font-family: ${LOCAL_MONO}; }`)
      .replace(/^\s*svg\s*\{/gm, `  svg[data-bm-id="${scopeId}"] {`)}\n</style>`);

  const ids = new Set(Array.from(out.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
  if (ids.size) {
    out = out
      .replace(/\bid="([^"]+)"/g, (_, id: string) => `id="${scopeId}-${id}"`)
      .replace(/url\(#([^)]+)\)/g, (all, id: string) => (ids.has(id) ? `url(#${scopeId}-${id})` : all))
      .replace(/\b(xlink:)?href="#([^"]+)"/g, (all, ns: string | undefined, id: string) => (ids.has(id) ? `${ns ?? ''}href="#${scopeId}-${id}"` : all));
  }
  return { svg: out, ...dims };
}

let initializedFallbackTheme: ThemeMode | null = null;
let fallbackSeq = 0;
let fallbackQueue: Promise<void> = Promise.resolve();

function renderFallbackMermaid(code: string, theme: ThemeMode): Promise<RenderedDiagram> {
  const run = async (): Promise<RenderedDiagram> => {
    const mermaid = (await import('mermaid')).default;
    if (initializedFallbackTheme !== theme) {
      initializedFallbackTheme = theme;
      const p = PALETTES[theme];
      mermaid.initialize({
        startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
        darkMode: theme === 'dark', theme: 'base', fontFamily: LOCAL_SANS,
        flowchart: { curve: 'basis', padding: 12, nodeSpacing: 32, rankSpacing: 36, useMaxWidth: true },
        themeVariables: {
          darkMode: theme === 'dark', background: p.bg, mainBkg: p.surface, primaryColor: p.surface,
          primaryBorderColor: p.border, primaryTextColor: p.fg, lineColor: p.line, secondaryColor: p.sec,
          secondaryBorderColor: p.border, secondaryTextColor: p.fg, tertiaryColor: theme === 'light' ? p.surface : p.bg,
          tertiaryBorderColor: p.tertBorder, tertiaryTextColor: p.line, textColor: p.fg, nodeTextColor: p.fg,
          edgeLabelBackground: p.bg, clusterBkg: p.sec, clusterBorder: p.border, titleColor: p.fg,
          actorBkg: p.surface, actorBorder: p.border, actorTextColor: p.fg, signalColor: p.accent,
          signalTextColor: p.fg, fontFamily: LOCAL_SANS, fontSize: '14px',
        },
      });
    }
    const id = `ab-mermaid-${theme}-${++fallbackSeq}`;
    try {
      const { svg } = await mermaid.render(id, code);
      return { svg, engine: 'mermaid', ...parseSvgDimensions(svg) };
    } catch (err) {
      if (typeof document !== 'undefined') (document.getElementById(`d${id}`) || document.getElementById(id))?.remove();
      throw err;
    }
  };
  const next = fallbackQueue.then(run, run);
  fallbackQueue = next.then(() => undefined, () => undefined);
  return next;
}

type Segment = { kind: 'markdown' | 'mermaid'; content: string };

// Fence-aware splitter so ```mermaid nested inside outer ````code```` fences is never misparsed as a diagram.
export function splitMarkdownSegments(source: string): Segment[] {
  const lines = source.split(/\r?\n/);
  const segments: Segment[] = [];
  let mdBuf: string[] = [];
  let mermaidBuf: string[] = [];
  let outerFence: { char: '`' | '~'; len: number } | null = null;
  let mermaidFence: { char: '`' | '~'; len: number } | null = null;

  const flushMd = () => {
    const text = mdBuf.join('\n');
    if (text.trim()) segments.push({ kind: 'markdown', content: text });
    mdBuf = [];
  };

  for (const line of lines) {
    if (mermaidFence) {
      const closeRe = new RegExp(`^[ \\t]{0,3}${mermaidFence.char}{${mermaidFence.len},}[ \\t]*$`);
      if (closeRe.test(line)) {
        const code = mermaidBuf.join('\n').trim();
        if (code) segments.push({ kind: 'mermaid', content: code });
        mermaidBuf = [];
        mermaidFence = null;
      } else {
        mermaidBuf.push(line);
      }
      continue;
    }

    if (outerFence) {
      mdBuf.push(line);
      const closeRe = new RegExp(`^[ \\t]{0,3}${outerFence.char}{${outerFence.len},}[ \\t]*$`);
      if (closeRe.test(line)) outerFence = null;
      continue;
    }

    const openMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([^\s`~]*)[ \t]*$/);
    if (openMatch) {
      const fence = openMatch[1];
      const info = openMatch[2].toLowerCase();
      const char = fence[0] as '`' | '~';
      if (info === 'mermaid') {
        flushMd();
        mermaidFence = { char, len: fence.length };
      } else {
        outerFence = { char, len: fence.length };
        mdBuf.push(line);
      }
      continue;
    }

    mdBuf.push(line);
  }

  // Unclosed mermaid fence falls back safely to markdown text
  if (mermaidFence) {
    mdBuf.push(`${mermaidFence.char.repeat(mermaidFence.len)}mermaid`, ...mermaidBuf);
  }
  flushMd();
  return segments;
}

function wrapTablesForScroll(html: string): string {
  return html.replace(/<table\b/g, '<div class="deliv-table-wrap"><table').replace(/<\/table>/g, '</table></div>');
}

function MermaidBlock({ code, theme, variant }: { code: string; theme: ThemeMode; variant: 'default' | 'deliverable' }) {
  const reactId = useId();
  const scopeId = useMemo(() => `bm-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId]);
  const [fallbackResult, setFallbackResult] = useState<RenderedDiagram | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'source'>('diagram');
  const [preferHorizontal, setPreferHorizontal] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  const primaryBundle = useMemo(() => {
    try {
      const options = getBeautifulOptions(theme);
      const rawOriginal = renderMermaidSVG(code, options);
      const origDims = parseSvgDimensions(rawOriginal);
      const canReflow = TOP_LEVEL_LR_RE.test(code) && !/^\s*direction\s+(?:LR|RL|TB|TD|BT)\b/im.test(code);
      const isExtremeStrip = Boolean(origDims.width && origDims.height && origDims.width > 1200 && origDims.width / origDims.height > 4.5 && canReflow);

      if (isExtremeStrip && !preferHorizontal) {
        try {
          const rawVertical = renderMermaidSVG(code.replace(TOP_LEVEL_LR_RE, '$1$2$3TB'), options);
          const processed = postProcessBeautifulSvg(rawVertical, `${scopeId}-${theme}-tb`);
          return { rendered: { ...processed, rawBeautifulSvg: rawVertical, engine: 'beautiful' as const }, canToggleLayout: true, isReflowedVertical: true };
        } catch {}
      }
      const processed = postProcessBeautifulSvg(rawOriginal, `${scopeId}-${theme}`);
      return { rendered: { ...processed, rawBeautifulSvg: rawOriginal, engine: 'beautiful' as const }, canToggleLayout: isExtremeStrip, isReflowedVertical: false };
    } catch { return null; }
  }, [code, theme, scopeId, preferHorizontal]);

  const primaryResult = primaryBundle?.rendered ?? null;
  const canToggleLayout = primaryBundle?.canToggleLayout ?? false;
  const isReflowedVertical = primaryBundle?.isReflowedVertical ?? false;

  useEffect(() => {
    if (primaryResult) { setFallbackResult(null); setErrorMsg(null); return; }
    let cancelled = false;
    setErrorMsg(null);
    renderFallbackMermaid(code, theme)
      .then((res) => { if (!cancelled) setFallbackResult(res); })
      .catch((err) => {
        if (!cancelled) {
          setFallbackResult(null);
          setErrorMsg((err instanceof Error ? err.message : '语法解析失败').split('\n')[0] || '语法解析失败');
        }
      });
    return () => { cancelled = true; };
  }, [code, theme, primaryResult]);

  const active = primaryResult ?? fallbackResult;
  const showDiagram = viewMode === 'diagram' && Boolean(active) && !errorMsg;
  const isWide = Boolean(active?.width && active.width > 920);
  const zoomSvg = useMemo(() => {
    if (!zoomOpen || !active) return null;
    return active.engine === 'beautiful' && active.rawBeautifulSvg
      ? postProcessBeautifulSvg(active.rawBeautifulSvg, `${scopeId}-${theme}-zoom`).svg
      : active.svg;
  }, [zoomOpen, active, scopeId, theme]);
  const canvasStyle = active?.width ? ({ '--mermaid-natural-w': `${active.width}px` } as CSSProperties) : undefined;

  if (variant === 'deliverable') {
    return (
      <>
        <div className="deliv-diagram" data-mermaid-block="true" data-mermaid-theme={theme} data-mermaid-engine={active?.engine ?? 'none'}>
          <div className="deliv-diag-controls">
            {showDiagram && canToggleLayout && (
              <button type="button" className="deliv-diag-link" onClick={() => setPreferHorizontal((v) => !v)}>
                {isReflowedVertical ? '横向' : '纵向'}
              </button>
            )}
            {!errorMsg && (
              <button type="button" className="deliv-diag-link" onClick={() => setViewMode((v) => (v === 'diagram' ? 'source' : 'diagram'))}>
                {viewMode === 'diagram' ? '源码' : '图形'}
              </button>
            )}
            {showDiagram && <button type="button" className="deliv-diag-link" onClick={() => setZoomOpen(true)}>放大</button>}
          </div>

          {showDiagram && active ? (
            <div className="mermaid-canvas deliv-diagram-canvas" data-mermaid-engine={active.engine} data-mermaid-wide={String(isWide)}
              style={canvasStyle} role="button" tabIndex={0} aria-label="点击放大查看关系图"
              onClick={() => setZoomOpen(true)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomOpen(true); } }}
              dangerouslySetInnerHTML={{ __html: active.svg }} />
          ) : (
            <div className="deliv-diag-source-wrap">
              <pre className="deliv-diag-source-pre"><code>{code}</code></pre>
              {errorMsg && <div className="deliv-diag-error" role="status">图形渲染回退为源码：{errorMsg}</div>}
            </div>
          )}
        </div>

        {zoomOpen && zoomSvg && active && (
          <LightboxDialog ariaLabel="关系图放大查看" closeLabel="关闭图形预览" title="关系图"
            meta={isWide ? '可左右滚动' : undefined} shellClass="lightbox-mermaid-shell" onClose={() => setZoomOpen(false)}>
            <div className="lightbox-stage lightbox-mermaid-stage" data-mermaid-engine={active.engine}
              data-mermaid-wide={String(isWide)} style={canvasStyle} dangerouslySetInnerHTML={{ __html: zoomSvg }} />
          </LightboxDialog>
        )}
      </>
    );
  }

  return (
    <>
      <div className="mermaid-block" data-mermaid-block="true" data-mermaid-theme={theme} data-mermaid-engine={active?.engine ?? 'none'}>
        <div className="mermaid-toolbar">
          <div className="mermaid-toolbar-left">
            <span className="mermaid-label mono">Mermaid</span>
            {showDiagram && (isReflowedVertical || isWide) && (
              <span className="mermaid-scroll-hint">{isReflowedVertical ? '已自动纵向折排' : '可左右滚动'}</span>
            )}
          </div>
          <div className="mermaid-actions">
            {showDiagram && canToggleLayout && (
              <button type="button" className="mermaid-action-btn" onClick={() => setPreferHorizontal((v) => !v)}>
                {isReflowedVertical ? '原横向' : '纵向排'}
              </button>
            )}
            {!errorMsg && (
              <button type="button" className="mermaid-action-btn" onClick={() => setViewMode((v) => (v === 'diagram' ? 'source' : 'diagram'))}>
                {viewMode === 'diagram' ? '源码' : '图形'}
              </button>
            )}
            {showDiagram && <button type="button" className="mermaid-action-btn" onClick={() => setZoomOpen(true)}>放大</button>}
          </div>
        </div>

        {showDiagram && active ? (
          <div className="mermaid-canvas" data-mermaid-engine={active.engine} data-mermaid-wide={String(isWide)}
            style={canvasStyle} role="button" tabIndex={0} aria-label="点击放大查看架构图"
            onClick={() => setZoomOpen(true)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomOpen(true); } }}
            dangerouslySetInnerHTML={{ __html: active.svg }} />
        ) : (
          <div className="mermaid-source-wrap">
            <pre className="mermaid-source-pre"><code>{code}</code></pre>
            {errorMsg && <div className="mermaid-error-note mono" role="status">Mermaid 语法解析失败：{errorMsg}</div>}
          </div>
        )}
      </div>

      {zoomOpen && zoomSvg && active && (
        <LightboxDialog ariaLabel="Mermaid 图形放大查看" closeLabel="关闭图形预览" title="Mermaid 架构图"
          meta={isWide ? '可左右滚动' : undefined} shellClass="lightbox-mermaid-shell" onClose={() => setZoomOpen(false)}>
          <div className="lightbox-stage lightbox-mermaid-stage" data-mermaid-engine={active.engine}
            data-mermaid-wide={String(isWide)} style={canvasStyle} dangerouslySetInnerHTML={{ __html: zoomSvg }} />
        </LightboxDialog>
      )}
    </>
  );
}

export function MarkdownContent({ source, className, variant = 'default' }: { source: string; className?: string; variant?: 'default' | 'deliverable' }) {
  const { theme } = useTheme();
  const segments = useMemo(() => splitMarkdownSegments(source), [source]);
  if (!source) return null;
  const rootClass = variant === 'deliverable' ? 'deliv-prose-flow' : 'md-prose';

  return (
    <div className={`${rootClass}${className ? ` ${className}` : ''}`}>
      {segments.map((seg, i) => {
        if (seg.kind === 'mermaid') {
          return <MermaidBlock key={`mermaid-${i}`} code={seg.content} theme={theme} variant={variant} />;
        }
        const html = renderMarkdown(seg.content);
        const safeHtml = variant === 'deliverable' ? wrapTablesForScroll(html) : html;
        return <div key={`md-${i}`} dangerouslySetInnerHTML={{ __html: safeHtml }} />;
      })}
    </div>
  );
}
