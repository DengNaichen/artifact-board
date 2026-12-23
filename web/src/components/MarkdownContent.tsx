import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { renderMermaidSVG, type RenderOptions } from 'beautiful-mermaid';
import { renderMarkdown } from '../utils/markdown';
import { useTheme, type ThemeMode } from '../utils/theme';

const LOCAL_SANS_STACK =
  'Inter, -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const LOCAL_MONO_STACK =
  '"JetBrains Mono", ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';

const WIDE_DIAGRAM_THRESHOLD_PX = 920;
const EXTREME_STRIP_MIN_WIDTH_PX = 1200;
const EXTREME_STRIP_ASPECT_RATIO = 4.5;

const TOP_LEVEL_LR_RE = /^(\s*(?:%%[^\n]*\n\s*)*)(flowchart|graph)([ \t]+)(LR|RL)\b/i;

function canReflowHorizontalToVertical(code: string): boolean {
  if (!TOP_LEVEL_LR_RE.test(code)) return false;
  if (/^\s*direction\s+(?:LR|RL|TB|TD|BT)\b/im.test(code)) return false;
  return true;
}

function convertHorizontalToVertical(code: string): string {
  return code.replace(TOP_LEVEL_LR_RE, '$1$2$3TB');
}

type MermaidEngine = 'beautiful' | 'mermaid';

interface RenderedDiagram {
  svg: string;
  rawBeautifulSvg?: string;
  engine: MermaidEngine;
  width: number | null;
  height: number | null;
}

function getBeautifulOptions(theme: ThemeMode): RenderOptions {
  if (theme === 'light') {
    return {
      bg: '#F6F8FC',
      fg: '#0F172A',
      surface: '#FFFFFF',
      border: '#BFDBFE',
      line: '#3B82F6',
      muted: '#475569',
      accent: '#2563EB',
      padding: 28,
      nodeSpacing: 28,
      layerSpacing: 44,
      transparent: true,
    };
  }

  return {
    bg: '#12161F',
    fg: '#F1F5F9',
    surface: '#1C2230',
    border: '#334155',
    line: '#60A5FA',
    muted: '#94A3B8',
    accent: '#38BDF8',
    padding: 28,
    nodeSpacing: 28,
    layerSpacing: 44,
    transparent: true,
  };
}

function parseSvgDimensions(svg: string): { width: number | null; height: number | null } {
  const vbMatch = svg.match(/viewBox=["'][\s]*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)[\s]*["']/i);
  if (vbMatch) {
    const w = Number.parseFloat(vbMatch[1]);
    const h = Number.parseFloat(vbMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: Math.round(w), height: Math.round(h) };
    }
  }
  const wMatch = svg.match(/\bwidth=["']([\d.]+)(?:px)?["']/i);
  const hMatch = svg.match(/\bheight=["']([\d.]+)(?:px)?["']/i);
  const w = wMatch ? Number.parseFloat(wMatch[1]) : NaN;
  const h = hMatch ? Number.parseFloat(hMatch[1]) : NaN;
  return {
    width: Number.isFinite(w) && w > 0 ? Math.round(w) : null,
    height: Number.isFinite(h) && h > 0 ? Math.round(h) : null,
  };
}

/**
 * Post-processes beautiful-mermaid SVG output so it is:
 * 1. 100% offline (strips Google Fonts @import URLs and applies local font stacks).
 * 2. Style-isolated (scopes <style> rules to svg[data-bm-id="..."] so nothing leaks globally).
 * 3. ID-namespaced (avoids arrowhead/marker ID collisions across multiple diagrams or lightbox).
 */
function postProcessBeautifulSvg(rawSvg: string, scopeId: string): { svg: string; width: number | null; height: number | null } {
  const dims = parseSvgDimensions(rawSvg);
  let out = rawSvg;

  // 1. Add unique scope attribute to root <svg>
  out = out.replace(/<svg\b/, `<svg data-bm-id="${scopeId}"`);

  // 2. Strip remote font @import and scope <style> selectors to this SVG instance
  out = out.replace(/<style>([\s\S]*?)<\/style>/, (_match, css: string) => {
    let scoped = css
      .replace(/@import\s+url\([^)]*\);\s*/gi, '')
      .replace(/^\s*text\s*\{[^}]*\}/gm, `  svg[data-bm-id="${scopeId}"] text { font-family: ${LOCAL_SANS_STACK}; }`)
      .replace(/^\s*\.mono\s*\{[^}]*\}/gm, `  svg[data-bm-id="${scopeId}"] .mono { font-family: ${LOCAL_MONO_STACK}; }`)
      .replace(/^\s*svg\s*\{/gm, `  svg[data-bm-id="${scopeId}"] {`);
    return `<style>\n${scoped}\n</style>`;
  });

  // 3. Collect and namespace all element IDs inside the SVG
  const ids = new Set<string>();
  const idRe = /\bid="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = idRe.exec(out)) !== null) {
    ids.add(m[1]);
  }
  if (ids.size > 0) {
    out = out.replace(/\bid="([^"]+)"/g, (_all, id: string) => `id="${scopeId}-${id}"`);
    out = out.replace(/url\(#([^)]+)\)/g, (all, id: string) => (ids.has(id) ? `url(#${scopeId}-${id})` : all));
    out = out.replace(/\b(xlink:)?href="#([^"]+)"/g, (all, ns: string | undefined, id: string) =>
      ids.has(id) ? `${ns ?? ''}href="#${scopeId}-${id}"` : all,
    );
  }

  return { svg: out, width: dims.width, height: dims.height };
}

// ============================================================
// Official Mermaid Lazy Fallback (for diagram types not yet in beautiful-mermaid)
// ============================================================

let initializedFallbackTheme: ThemeMode | null = null;
let fallbackSeq = 0;

function getFallbackThemeVariables(theme: ThemeMode) {
  if (theme === 'light') {
    return {
      darkMode: false,
      background: '#F6F8FC',
      mainBkg: '#FFFFFF',
      primaryColor: '#FFFFFF',
      primaryBorderColor: '#BFDBFE',
      primaryTextColor: '#0F172A',
      lineColor: '#3B82F6',
      secondaryColor: '#EFF4FF',
      secondaryBorderColor: '#BFDBFE',
      secondaryTextColor: '#0F172A',
      tertiaryColor: '#FFFFFF',
      tertiaryBorderColor: '#D8E3F6',
      tertiaryTextColor: '#475569',
      textColor: '#0F172A',
      nodeTextColor: '#0F172A',
      edgeLabelBackground: '#F6F8FC',
      clusterBkg: '#EFF4FF',
      clusterBorder: '#BFDBFE',
      titleColor: '#0F172A',
      actorBkg: '#FFFFFF',
      actorBorder: '#BFDBFE',
      actorTextColor: '#0F172A',
      signalColor: '#2563EB',
      signalTextColor: '#0F172A',
      fontFamily: LOCAL_SANS_STACK,
      fontSize: '14px',
    };
  }

  return {
    darkMode: true,
    background: '#12161F',
    mainBkg: '#1C2230',
    primaryColor: '#1C2230',
    primaryBorderColor: '#334155',
    primaryTextColor: '#F1F5F9',
    lineColor: '#60A5FA',
    secondaryColor: '#161B26',
    secondaryBorderColor: '#2B3548',
    secondaryTextColor: '#F1F5F9',
    tertiaryColor: '#12161F',
    tertiaryBorderColor: '#252E40',
    tertiaryTextColor: '#94A3B8',
    textColor: '#F1F5F9',
    nodeTextColor: '#F1F5F9',
    edgeLabelBackground: '#12161F',
    clusterBkg: '#151A25',
    clusterBorder: '#334155',
    titleColor: '#F1F5F9',
    actorBkg: '#1C2230',
    actorBorder: '#334155',
    actorTextColor: '#F1F5F9',
    signalColor: '#38BDF8',
    signalTextColor: '#F1F5F9',
    fontFamily: LOCAL_SANS_STACK,
    fontSize: '14px',
  };
}

let fallbackRenderQueue: Promise<void> = Promise.resolve();

function renderFallbackMermaidSerialized(code: string, theme: ThemeMode): Promise<RenderedDiagram> {
  const run = async (): Promise<RenderedDiagram> => {
    const mod = await import('mermaid');
    const mermaid = mod.default;

    if (initializedFallbackTheme !== theme) {
      initializedFallbackTheme = theme;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        darkMode: theme === 'dark',
        theme: 'base',
        fontFamily: LOCAL_SANS_STACK,
        flowchart: {
          curve: 'basis',
          padding: 12,
          nodeSpacing: 32,
          rankSpacing: 36,
          useMaxWidth: true,
        },
        themeVariables: getFallbackThemeVariables(theme),
      });
    }

    const renderId = `ab-mermaid-${theme}-${++fallbackSeq}`;
    try {
      const result = await mermaid.render(renderId, code);
      const dims = parseSvgDimensions(result.svg);
      return {
        svg: result.svg,
        engine: 'mermaid',
        width: dims.width,
        height: dims.height,
      };
    } catch (err) {
      if (typeof document !== 'undefined') {
        const stray = document.getElementById(`d${renderId}`) || document.getElementById(renderId);
        stray?.remove();
      }
      throw err;
    }
  };

  const next = fallbackRenderQueue.then(run, run);
  fallbackRenderQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

// ============================================================
// Markdown + Mermaid Segmentation
// ============================================================

type MarkdownSegment =
  | { kind: 'markdown'; content: string }
  | { kind: 'mermaid'; content: string };

function splitMarkdownSegments(source: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const fenceRe = /```mermaid[ \t]*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRe.exec(source)) !== null) {
    if (match.index > lastIndex) {
      const before = source.slice(lastIndex, match.index);
      if (before.trim()) {
        segments.push({ kind: 'markdown', content: before });
      }
    }
    const code = (match[1] ?? '').trim();
    if (code) {
      segments.push({ kind: 'mermaid', content: code });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < source.length) {
    const rest = source.slice(lastIndex);
    if (rest.trim()) {
      segments.push({ kind: 'markdown', content: rest });
    }
  }

  return segments;
}

interface MermaidBlockProps {
  code: string;
  theme: ThemeMode;
}

function MermaidBlock({ code, theme }: MermaidBlockProps) {
  const reactId = useId();
  const scopeId = useMemo(() => `bm-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`, [reactId]);

  const [fallbackResult, setFallbackResult] = useState<RenderedDiagram | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diagram' | 'source'>('diagram');
  const [preferOriginalHorizontal, setPreferOriginalHorizontal] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);

  // Synchronous primary render with beautiful-mermaid (zero layout flash).
  // Automatically detects extreme horizontal noodles (LR/RL with >1200px width and >4.5:1 aspect)
  // and offers a clean TB reflow by default while keeping original horizontal toggleable.
  const primaryBundle = useMemo<{
    rendered: RenderedDiagram;
    canToggleLayout: boolean;
    isReflowedVertical: boolean;
  } | null>(() => {
    try {
      const options = getBeautifulOptions(theme);
      const rawOriginal = renderMermaidSVG(code, options);
      const origDims = parseSvgDimensions(rawOriginal);
      const isExtremeStrip = Boolean(
        origDims.width &&
        origDims.height &&
        origDims.width > EXTREME_STRIP_MIN_WIDTH_PX &&
        origDims.width / origDims.height > EXTREME_STRIP_ASPECT_RATIO &&
        canReflowHorizontalToVertical(code),
      );

      if (isExtremeStrip && !preferOriginalHorizontal) {
        try {
          const verticalCode = convertHorizontalToVertical(code);
          const rawVertical = renderMermaidSVG(verticalCode, options);
          const processedV = postProcessBeautifulSvg(rawVertical, `${scopeId}-${theme}-tb`);
          return {
            rendered: {
              svg: processedV.svg,
              rawBeautifulSvg: rawVertical,
              engine: 'beautiful',
              width: processedV.width,
              height: processedV.height,
            },
            canToggleLayout: true,
            isReflowedVertical: true,
          };
        } catch {
          // Fall through to original horizontal render if TB reflow fails
        }
      }

      const processed = postProcessBeautifulSvg(rawOriginal, `${scopeId}-${theme}`);
      return {
        rendered: {
          svg: processed.svg,
          rawBeautifulSvg: rawOriginal,
          engine: 'beautiful',
          width: processed.width,
          height: processed.height,
        },
        canToggleLayout: isExtremeStrip,
        isReflowedVertical: false,
      };
    } catch {
      return null;
    }
  }, [code, theme, scopeId, preferOriginalHorizontal]);

  const primaryResult = primaryBundle?.rendered ?? null;
  const canToggleLayout = primaryBundle?.canToggleLayout ?? false;
  const isReflowedVertical = primaryBundle?.isReflowedVertical ?? false;

  // Silent async fallback to official mermaid only when beautiful-mermaid cannot parse/render
  useEffect(() => {
    if (primaryResult) {
      setFallbackResult(null);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    setErrorMsg(null);

    renderFallbackMermaidSerialized(code, theme)
      .then((rendered) => {
        if (!cancelled) {
          setFallbackResult(rendered);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFallbackResult(null);
          const msg = err instanceof Error ? err.message : '语法解析失败';
          setErrorMsg(msg.split('\n')[0] || '语法解析失败');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, theme, primaryResult]);

  useEffect(() => {
    if (!zoomOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [zoomOpen]);

  const active = primaryResult ?? fallbackResult;
  const showDiagram = viewMode === 'diagram' && Boolean(active) && !errorMsg;
  const isWide = Boolean(active?.width && active.width > WIDE_DIAGRAM_THRESHOLD_PX);

  // Separate scoped SVG for lightbox so marker IDs never collide with inline diagram
  const zoomSvg = useMemo(() => {
    if (!zoomOpen || !active) return null;
    if (active.engine === 'beautiful' && active.rawBeautifulSvg) {
      return postProcessBeautifulSvg(active.rawBeautifulSvg, `${scopeId}-${theme}-zoom`).svg;
    }
    return active.svg;
  }, [zoomOpen, active, scopeId, theme]);

  const canvasStyle = useMemo<CSSProperties | undefined>(() => {
    if (!active?.width) return undefined;
    return {
      '--mermaid-natural-w': `${active.width}px`,
    } as CSSProperties;
  }, [active?.width]);

  return (
    <>
      <div
        className="mermaid-block"
        data-mermaid-block="true"
        data-mermaid-theme={theme}
        data-mermaid-engine={active?.engine ?? 'none'}
      >
        <div className="mermaid-toolbar">
          <div className="mermaid-toolbar-left">
            <span className="mermaid-label mono">Mermaid</span>
            {showDiagram && isReflowedVertical && (
              <span className="mermaid-scroll-hint">已自动纵向折排</span>
            )}
            {showDiagram && !isReflowedVertical && isWide && (
              <span className="mermaid-scroll-hint">可左右滚动</span>
            )}
          </div>
          <div className="mermaid-actions">
            {showDiagram && canToggleLayout && (
              <button
                type="button"
                className="mermaid-action-btn"
                onClick={() => setPreferOriginalHorizontal((prev) => !prev)}
              >
                {isReflowedVertical ? '原横向' : '纵向排'}
              </button>
            )}
            {!errorMsg && (
              <button
                type="button"
                className="mermaid-action-btn"
                onClick={() => setViewMode((prev) => (prev === 'diagram' ? 'source' : 'diagram'))}
              >
                {viewMode === 'diagram' ? '源码' : '图形'}
              </button>
            )}
            {showDiagram && (
              <button
                type="button"
                className="mermaid-action-btn"
                onClick={() => setZoomOpen(true)}
              >
                放大
              </button>
            )}
          </div>
        </div>

        {showDiagram && active ? (
          <div
            className="mermaid-canvas"
            data-mermaid-engine={active.engine}
            data-mermaid-wide={isWide ? 'true' : 'false'}
            style={canvasStyle}
            role="button"
            tabIndex={0}
            aria-label="点击放大查看架构图"
            onClick={() => setZoomOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setZoomOpen(true);
              }
            }}
            dangerouslySetInnerHTML={{ __html: active.svg }}
          />
        ) : (
          <div className="mermaid-source-wrap">
            <pre className="mermaid-source-pre">
              <code>{code}</code>
            </pre>
            {errorMsg && (
              <div className="mermaid-error-note mono" role="status">
                Mermaid 语法解析失败：{errorMsg}
              </div>
            )}
          </div>
        )}
      </div>

      {zoomOpen && zoomSvg && active && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Mermaid 图形放大查看"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomOpen(false);
          }}
        >
          <div className="lightbox-shell lightbox-mermaid-shell" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-bar">
              <div className="lightbox-meta">
                <span className="lightbox-name mono">Mermaid 架构图</span>
                {isWide && <span className="lightbox-size">可左右滚动</span>}
              </div>
              <div className="lightbox-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label="关闭图形预览"
                  onClick={() => setZoomOpen(false)}
                >
                  关闭
                </button>
              </div>
            </div>
            <div
              className="lightbox-stage lightbox-mermaid-stage"
              data-mermaid-engine={active.engine}
              data-mermaid-wide={isWide ? 'true' : 'false'}
              style={canvasStyle}
              dangerouslySetInnerHTML={{ __html: zoomSvg }}
            />
          </div>
        </div>
      )}
    </>
  );
}

interface MarkdownContentProps {
  source: string;
  className?: string;
}

export function MarkdownContent({ source, className }: MarkdownContentProps) {
  const { theme } = useTheme();
  const segments = useMemo(() => splitMarkdownSegments(source), [source]);

  if (!source) return null;

  return (
    <div className={`md-prose${className ? ` ${className}` : ''}`}>
      {segments.map((seg, idx) =>
        seg.kind === 'mermaid' ? (
          <MermaidBlock key={`mermaid-${idx}`} code={seg.content} theme={theme} />
        ) : (
          <div
            key={`md-${idx}`}
            dangerouslySetInnerHTML={{ __html: renderMarkdown(seg.content) }}
          />
        ),
      )}
    </div>
  );
}
