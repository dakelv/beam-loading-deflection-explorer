import React, { useState, useMemo, useRef, useEffect } from "react";

/* ============================================================
   Beam Loading & Deflection Explorer  —  v2
   Professional engineering-drawing rendering, tuned for
   embedding in D2L Brightspace as an iframe (~700–980px wide).
   Physics: Euler–Bernoulli, EI = 1 (relative units).
   ============================================================ */

const L = 6;               // beam length, m
const N = 241;             // samples along the beam
const DX = L / (N - 1);
const XS = Array.from({ length: N }, (_, i) => i * DX);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmt = (v, d = 1) => (Object.is(v, -0) ? 0 : v).toFixed(d);
const idxOf = (x) => clamp(Math.round(x / DX), 0, N - 1);

/* ---------------- beam physics (unchanged, verified) ---------------- */

function shearAt(x, reactions, pointLoads, udls) {
  let V = 0;
  reactions.forEach((r) => { if (r.pos <= x + 1e-9) V += r.R; });
  pointLoads.forEach((p) => { if (p.pos <= x + 1e-9) V -= p.mag; });
  udls.forEach((u) => {
    const s = Math.max(u.start, 0);
    const e = Math.min(u.end, x);
    if (e > s) V -= u.mag * (e - s);
  });
  return V;
}

function integrateForward(arr, dx) {
  const out = [0];
  for (let i = 1; i < arr.length; i++) out.push(out[i - 1] + 0.5 * (arr[i] + arr[i - 1]) * dx);
  return out;
}
function integrateBackward(arr, dx) {
  const n = arr.length;
  const out = new Array(n);
  out[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) out[i] = out[i + 1] + 0.5 * (arr[i] + arr[i + 1]) * dx;
  return out;
}

function computeBeamState(supports, loads) {
  const pointLoads = loads.filter((l) => l.type === "point").map((l) => ({ pos: l.pos, mag: l.mag }));
  const udls = loads
    .filter((l) => l.type === "udl")
    .map((l) => ({ start: Math.min(l.start, l.end), end: Math.max(l.start, l.end), mag: l.mag }));

  const fixedSupport = supports.find((s) => s.type === "fixed");
  let mode, reactions, fixedEnd = null;

  if (fixedSupport) {
    mode = "cantilever";
    const f = fixedSupport.pos;
    const totalLoad =
      pointLoads.reduce((s, p) => s + p.mag, 0) + udls.reduce((s, u) => s + u.mag * (u.end - u.start), 0);
    reactions = [{ pos: f, R: totalLoad, id: fixedSupport.id }];
    fixedEnd = { pos: f, side: f < L / 2 ? "left" : "right" };
  } else {
    mode = "simply-supported";
    const [s1, s2] = supports;
    const a = Math.min(s1.pos, s2.pos);
    const b = Math.max(s1.pos, s2.pos);
    let totalLoad = 0, momentAboutA = 0;
    pointLoads.forEach((p) => { totalLoad += p.mag; momentAboutA += p.mag * (p.pos - a); });
    udls.forEach((u) => {
      const W = u.mag * (u.end - u.start);
      const xc = (u.start + u.end) / 2;
      totalLoad += W;
      momentAboutA += W * (xc - a);
    });
    const Rb = (b - a) > 1e-6 ? momentAboutA / (b - a) : 0;
    const Ra = totalLoad - Rb;
    reactions = [
      { pos: a, R: Ra, id: s1.pos <= s2.pos ? s1.id : s2.id },
      { pos: b, R: Rb, id: s1.pos <= s2.pos ? s2.id : s1.id },
    ];
  }

  const Vx = XS.map((x) => shearAt(x, reactions, pointLoads, udls));

  let Mx;
  if (mode === "cantilever" && fixedEnd.side === "left") {
    Mx = integrateBackward(Vx, DX).map((v) => -v);
  } else {
    Mx = integrateForward(Vx, DX);
  }

  const chi = Mx.map((m) => -m);
  const thetaRaw = integrateForward(chi, DX);
  const dRaw = integrateForward(thetaRaw, DX);

  let C1, C2;
  if (mode === "simply-supported") {
    const a = Math.min(reactions[0].pos, reactions[1].pos);
    const b = Math.max(reactions[0].pos, reactions[1].pos);
    const ia = idxOf(a), ib = idxOf(b);
    C1 = (b - a) > 1e-6 ? -(dRaw[ib] - dRaw[ia]) / (b - a) : 0;
    C2 = -dRaw[ia] - C1 * a;
  } else {
    const f = fixedEnd.pos;
    const iF = idxOf(f);
    C1 = -thetaRaw[iF];
    C2 = -dRaw[iF] - C1 * f;
  }
  const Dx = XS.map((x, i) => dRaw[i] + C1 * x + C2);

  return { mode, reactions, Vx, Mx, Dx, pointLoads, udls, fixedEnd };
}

function findExtreme(arr) {
  let maxAbs = -1, idx = 0;
  arr.forEach((v, i) => { if (Math.abs(v) > maxAbs) { maxAbs = Math.abs(v); idx = i; } });
  return { value: arr[idx], pos: XS[idx], idx };
}

/* ---------------- drawing geometry ---------------- */

const SVG_W = 760;
const MARGIN_L = 54;
const MARGIN_R = 24;
const USABLE_W = SVG_W - MARGIN_L - MARGIN_R;
const X_SCALE = USABLE_W / L;
const xPix = (x) => MARGIN_L + x * X_SCALE;

const BEAM_H = 196;        // beam panel height
const BEAM_Y = 104;        // undeformed beam axis
const BEAM_T = 10;         // drawn beam thickness (px)
const MAX_SAG = 34;        // max drawn deflection (px)
const RULER_Y = 168;       // dimension ruler baseline

const DIAG_H = 140;
const DIAG_PAD = 24;
const DIAG_BASE = DIAG_H / 2 + 4;
const DIAG_AMP = DIAG_H / 2 - DIAG_PAD;

const clampLabelX = (px) => clamp(px, MARGIN_L + 52, SVG_W - MARGIN_R - 52);

const INK = "#1B2430";
const MUTE = "#5B6672";
const GRID = "#E8ECEE";
const ACCENT = "#2E6F8E";
const POINT_C = "#B65C3A";   // point loads / negative shear
const UDL_C = "#C08A2E";     // UDLs / negative (hogging) moment
const SHEAR_POS = "#1F8A6E";
const MOM_POS = "#7A5FB0";

/* ---------------- component ---------------- */

let uidCounter = 1;
const nextId = (prefix) => `${prefix}${uidCounter++}`;

export default function BeamLoadingDeflectionExplorer() {
  const [supports, setSupports] = useState([
    { id: "s1", type: "pin", pos: 0 },
    { id: "s2", type: "roller", pos: 6 },
  ]);
  const [loads, setLoads] = useState([
    { id: "p1", type: "point", pos: 2.5, mag: 10 },
    { id: "u1", type: "udl", start: 3.5, end: 5.2, mag: 3 },
  ]);
  const [presetNote, setPresetNote] = useState(
    "Drag a load or a support — or try a preset — and watch all three views respond together."
  );
  const [activePreset, setActivePreset] = useState(null);
  const [hoverX, setHoverX] = useState(null);
  const [focusPos, setFocusPos] = useState(null);

  const beamSvgRef = useRef(null);
  const dragInfo = useRef(null);
  const prevMaxMRef = useRef(null);

  const beamState = useMemo(() => computeBeamState(supports, loads), [supports, loads]);
  const maxV = useMemo(() => findExtreme(beamState.Vx), [beamState]);
  const maxM = useMemo(() => findExtreme(beamState.Mx), [beamState]);
  const maxD = useMemo(() => findExtreme(beamState.Dx), [beamState]);

  useEffect(() => { prevMaxMRef.current = maxM.value; }, [maxM.value]);

  const dynamicNote = useMemo(() => {
    const prev = prevMaxMRef.current;
    let trend = "";
    if (prev != null) {
      const diff = Math.abs(maxM.value) - Math.abs(prev);
      if (Math.abs(diff) > 0.05) trend = diff > 0 ? " — higher than before" : " — lower than before";
    }
    return `Peak bending moment is ${fmt(maxM.value)} kN·m at x = ${fmt(maxM.pos, 2)} m${trend}.`;
  }, [maxM]);

  const clearPreset = () => { setActivePreset(null); setPresetNote(null); };

  /* ---------- mutators ---------- */

  const setSupportType = (id, type) => {
    setSupports((prev) => {
      let next = prev.map((s) => ({ ...s }));
      const target = next.find((s) => s.id === id);
      if (type === "fixed") {
        target.type = "fixed";
        target.pos = target.pos < L / 2 ? 0 : L;
        next.forEach((s) => { if (s.id !== id) s.type = "pin"; });
      } else {
        target.type = type;
      }
      return next;
    });
    clearPreset();
  };

  const setSupportPos = (id, pos) => {
    setSupports((prev) => {
      const s1 = prev.find((s) => s.id === id);
      const other = prev.find((s) => s.id !== id);
      if (s1.type === "fixed") return prev;
      const minGap = 0.4;
      let clamped;
      if (other.pos >= s1.pos) clamped = clamp(pos, 0, other.pos - minGap);
      else clamped = clamp(pos, other.pos + minGap, L);
      return prev.map((s) => (s.id === id ? { ...s, pos: clamped } : s));
    });
    clearPreset();
  };

  const updateLoad = (id, patch) => {
    setLoads((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    clearPreset();
  };
  const setPointPos = (id, pos) => updateLoad(id, { pos: clamp(pos, 0, L) });
  const setPointMag = (id, mag) => updateLoad(id, { mag: clamp(mag, 0.5, 30) });
  const setUdlStart = (id, start) => {
    setLoads((prev) => prev.map((l) => (l.id === id ? { ...l, start: clamp(start, 0, l.end - 0.3) } : l)));
    clearPreset();
  };
  const setUdlEnd = (id, end) => {
    setLoads((prev) => prev.map((l) => (l.id === id ? { ...l, end: clamp(end, l.start + 0.3, L) } : l)));
    clearPreset();
  };
  const setUdlMag = (id, mag) => updateLoad(id, { mag: clamp(mag, 0.5, 15) });

  const addPointLoad = () => {
    if (loads.filter((l) => l.type === "point").length >= 3) return;
    setLoads((prev) => [...prev, { id: nextId("p"), type: "point", pos: L / 2, mag: 8 }]);
    clearPreset();
  };
  const addUdl = () => {
    if (loads.filter((l) => l.type === "udl").length >= 2) return;
    setLoads((prev) => [...prev, { id: nextId("u"), type: "udl", start: 1, end: 2.5, mag: 3 }]);
    clearPreset();
  };
  const removeLoad = (id) => {
    setLoads((prev) => prev.filter((l) => l.id !== id));
    clearPreset();
  };

  const resetAll = () => {
    uidCounter = 1;
    setSupports([
      { id: "s1", type: "pin", pos: 0 },
      { id: "s2", type: "roller", pos: 6 },
    ]);
    setLoads([
      { id: "p1", type: "point", pos: 2.5, mag: 10 },
      { id: "u1", type: "udl", start: 3.5, end: 5.2, mag: 3 },
    ]);
    setActivePreset(null);
    setPresetNote("Drag a load or a support — or try a preset — and watch all three views respond together.");
  };

  const applyPreset = (key) => {
    if (key === "midspan") {
      setSupports([
        { id: "s1", type: "pin", pos: 0 },
        { id: "s2", type: "roller", pos: 6 },
      ]);
      setLoads([{ id: nextId("p"), type: "point", pos: 3, mag: 12 }]);
      setPresetNote("The peak moment lands exactly under the load, at midspan — the classic worst case.");
    } else if (key === "nearSupport") {
      setSupports([
        { id: "s1", type: "pin", pos: 0 },
        { id: "s2", type: "roller", pos: 6 },
      ]);
      setLoads([{ id: nextId("p"), type: "point", pos: 1, mag: 12 }]);
      setPresetNote("Same load, moved near a support: the peak moment drops sharply and shifts off-center.");
    } else if (key === "overhang") {
      setSupports([
        { id: "s1", type: "pin", pos: 0 },
        { id: "s2", type: "roller", pos: 4 },
      ]);
      setLoads([{ id: nextId("p"), type: "point", pos: 6, mag: 10 }]);
      setPresetNote("Pull the support inward and the beam overhangs — the moment flips negative (hogging) over the support.");
    }
    setActivePreset(key);
  };

  /* ---------- pointer / keyboard ---------- */

  const meterFromEvent = (e) => {
    const rect = beamSvgRef.current.getBoundingClientRect();
    const scale = rect.width / SVG_W;
    return clamp(((e.clientX - rect.left) / scale - MARGIN_L) / X_SCALE, 0, L);
  };

  const beginDrag = (e, kind, id) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragInfo.current = { kind, id };
  };

  const onDragMove = (e) => {
    if (!beamSvgRef.current) return;
    const meterX = meterFromEvent(e);
    setHoverX(meterX);
    if (!dragInfo.current) return;
    const { kind, id } = dragInfo.current;
    if (kind === "support") setSupportPos(id, meterX);
    else if (kind === "point") setPointPos(id, meterX);
    else if (kind === "udlStart") setUdlStart(id, meterX);
    else if (kind === "udlEnd") setUdlEnd(id, meterX);
    setFocusPos(meterX);
  };

  const endDrag = () => { dragInfo.current = null; };

  const nudgeKey = (e, apply, current) => {
    const step = e.shiftKey ? 0.5 : 0.1;
    if (e.key === "ArrowLeft") { apply(clamp(current - step, 0, L)); e.preventDefault(); }
    else if (e.key === "ArrowRight") { apply(clamp(current + step, 0, L)); e.preventDefault(); }
    else if (e.key === "Home") { apply(0); e.preventDefault(); }
    else if (e.key === "End") { apply(L); e.preventDefault(); }
  };

  const guideX = hoverX != null ? hoverX : focusPos;

  /* ---------- render helpers ---------- */

  const arrowH = (mag, lo, hi, minH, maxH) =>
    minH + (clamp(mag, lo, hi) - lo) * ((maxH - minH) / (hi - lo));

  const dAbsMax = Math.max(Math.abs(maxD.value), 1e-6);
  const exaggeration = MAX_SAG / dAbsMax;
  const deflY = (x) => BEAM_Y + beamState.Dx[idxOf(x)] * exaggeration;

  // Deflected beam drawn as a solid ribbon (the beam itself, bent)
  const beamRibbon = useMemo(() => {
    const top = [], bot = [];
    for (let i = 0; i < N; i += 2) {
      const x = xPix(XS[i]);
      const y = BEAM_Y + beamState.Dx[i] * exaggeration;
      top.push(`${x.toFixed(1)},${(y - BEAM_T / 2).toFixed(1)}`);
      bot.push(`${x.toFixed(1)},${(y + BEAM_T / 2).toFixed(1)}`);
    }
    return [...top, ...bot.reverse()].join(" ");
  }, [beamState.Dx, exaggeration]);

  const buildAreaSegments = (values, scale) => {
    const segs = [];
    let cur = null;
    values.forEach((v, i) => {
      const sign = v >= 0 ? 1 : -1;
      const px = xPix(XS[i]);
      const py = DIAG_BASE - v * scale;
      if (!cur || cur.sign !== sign) {
        if (cur) { cur.pts.push([px, DIAG_BASE]); segs.push(cur); }
        cur = { sign, pts: [[px, DIAG_BASE]] };
      }
      cur.pts.push([px, py]);
    });
    if (cur) { cur.pts.push([xPix(XS[N - 1]), DIAG_BASE]); segs.push(cur); }
    return segs;
  };

  const vAbsMax = Math.max(Math.abs(maxV.value), 0.5);
  const mAbsMax = Math.max(Math.abs(maxM.value), 0.5);
  const vScale = DIAG_AMP / vAbsMax;
  const mScale = DIAG_AMP / mAbsMax;
  const vSegs = useMemo(() => buildAreaSegments(beamState.Vx, vScale), [beamState.Vx, vScale]);
  const mSegs = useMemo(() => buildAreaSegments(beamState.Mx, mScale), [beamState.Mx, mScale]);

  const isCantilever = beamState.mode === "cantilever";
  const visibleSupports = isCantilever ? supports.filter((s) => s.type === "fixed") : supports;

  const meterGrid = (h) =>
    [0, 1, 2, 3, 4, 5, 6].map((m) => (
      <line key={m} x1={xPix(m)} y1={6} x2={xPix(m)} y2={h - 6} stroke={GRID} strokeWidth="1" />
    ));

  const guideLine = (h, withLabel = false) =>
    guideX != null && (
      <g className="pointer-events-none">
        <line x1={xPix(guideX)} y1={withLabel ? 22 : 4} x2={xPix(guideX)} y2={h - 4} stroke={ACCENT} strokeWidth="1.5" strokeDasharray="3 3" opacity="0.65" />
        {withLabel && (
          <text x={clampLabelX(xPix(guideX))} y={14} textAnchor="middle" fontSize="12" fontWeight="600"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill={ACCENT}
            stroke="#FFFFFF" strokeWidth="3.5" paintOrder="stroke">
            x = {fmt(guideX, 2)} m
          </text>
        )}
      </g>
    );

  const peakMarker = (px, py, text, color) => {
    const lx = clampLabelX(px);
    const above = py > DIAG_H / 2 ? false : true; // put label away from the axis edge
    const ly = above ? clamp(py + 20, 20, DIAG_H - 8) : clamp(py - 12, 16, DIAG_H - 10);
    return (
      <g className="pointer-events-none">
        <circle cx={px} cy={py} r="4.5" fill="#FFFFFF" stroke={color} strokeWidth="2.5" />
        <text x={lx} y={ly} textAnchor="middle" fontSize="12.5" fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fill={INK}
          stroke="#FFFFFF" strokeWidth="4" paintOrder="stroke">
          {text}
        </text>
      </g>
    );
  };

  const diagramSignKey = (posLabel, posColor, negLabel, negColor) => (
    <g className="pointer-events-none">
      <rect x={8} y={10} width="10" height="10" rx="2" fill={posColor} opacity="0.85" />
      <text x={22} y={19} fontSize="11.5" fill={MUTE} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">{posLabel}</text>
      <rect x={8} y={DIAG_H - 22} width="10" height="10" rx="2" fill={negColor} opacity="0.85" />
      <text x={22} y={DIAG_H - 13} fontSize="11.5" fill={MUTE} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">{negLabel}</text>
    </g>
  );

  const sectionLabel = (text, extra) => (
    <div className="mb-1 flex items-baseline justify-between">
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6672]">{text}</p>
      {extra}
    </div>
  );

  /* ---------- UI ---------- */

  return (
    <div className="w-full bg-[#F2F4F5] text-[#1B2430] font-sans antialiased">
      <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-5">

        {/* Header */}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#2E6F8E]">
              Intro Statics · Interactive
            </p>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight sm:text-2xl">
              Beam Loading &amp; Deflection Explorer
            </h1>
          </div>
          <span className={
            "rounded-full px-3 py-1 text-xs font-semibold " +
            (isCantilever ? "bg-[#F3EDE2] text-[#8A6420]" : "bg-[#E6F0F4] text-[#24586F]")
          }>
            {isCantilever ? "Cantilever" : "Simply supported"}
          </span>
        </div>

        {/* Presets */}
        <div className="mb-3 flex flex-wrap gap-2">
          {[
            { key: "midspan", label: "Load at midspan" },
            { key: "nearSupport", label: "Load near a support" },
            { key: "overhang", label: "Watch the moment flip" },
          ].map((p) => (
            <button
              key={p.key}
              onClick={() => applyPreset(p.key)}
              className={
                "rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E] focus-visible:ring-offset-1 " +
                (activePreset === p.key
                  ? "border-[#2E6F8E] bg-[#2E6F8E] text-white shadow-sm"
                  : "border-[#D7DDE1] bg-white text-[#37424E] hover:border-[#2E6F8E] hover:text-[#1B2430]")
              }
            >
              {p.label}
            </button>
          ))}
          <button
            onClick={resetAll}
            className="ml-auto rounded-full border border-[#D7DDE1] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#5B6672] transition-colors motion-reduce:transition-none hover:border-[#B65C3A] hover:text-[#B65C3A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E] focus-visible:ring-offset-1"
          >
            Reset
          </button>
        </div>

        {/* Insight note */}
        <div aria-live="polite"
          className="mb-4 rounded-lg border-l-4 border-[#2E6F8E] bg-[#E9F1F5] px-3.5 py-2 text-[13.5px] leading-snug text-[#1B2430]">
          {presetNote ?? dynamicNote}
        </div>

        {/* ===================== drawing stack ===================== */}
        <div
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerLeave={() => { setHoverX(null); endDrag(); }}
          className="rounded-2xl border border-[#E2E6E9] bg-white p-3 shadow-sm sm:p-4"
        >
          {/* --- BEAM --- */}
          {sectionLabel(
            "Beam & deflected shape",
            <span className="text-[11px] text-[#8A94A0]">deflection exaggerated for clarity</span>
          )}
          <svg
            ref={beamSvgRef}
            viewBox={`0 0 ${SVG_W} ${BEAM_H}`}
            className="w-full touch-none select-none"
            role="img"
            aria-label="Beam elevation view with supports, loads, and exaggerated deflected shape"
          >
            <defs>
              <linearGradient id="steelGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#7C8AA0" />
                <stop offset="45%" stopColor="#5A6B84" />
                <stop offset="100%" stopColor="#3D4C63" />
              </linearGradient>
              <pattern id="groundHatch" width="7" height="7" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
                <line x1="0" y1="0" x2="0" y2="7" stroke="#8A94A0" strokeWidth="1.4" />
              </pattern>
              <marker id="arrowPoint" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={POINT_C} />
              </marker>
              <marker id="arrowUdl" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={UDL_C} />
              </marker>
              <marker id="arrowReaction" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={SHEAR_POS} />
              </marker>
            </defs>

            {meterGrid(BEAM_H)}
            {guideLine(BEAM_H, true)}

            {/* original beam axis (ghost) */}
            <line x1={xPix(0)} y1={BEAM_Y} x2={xPix(L)} y2={BEAM_Y} stroke="#9AA6B2" strokeWidth="1.5" strokeDasharray="7 5" opacity="0.8" />

            {/* deflected beam ribbon */}
            <polygon points={beamRibbon} fill="url(#steelGrad)" stroke="#2E3A4E" strokeWidth="1" strokeLinejoin="round" />

            {/* supports */}
            {visibleSupports.map((s) => {
              const px = xPix(s.pos);
              if (s.type === "fixed") {
                const left = s.pos < L / 2;
                const wx = left ? px - 16 : px;
                return (
                  <g key={s.id}>
                    <rect x={wx} y={BEAM_Y - 40} width="16" height="80" fill="url(#groundHatch)" stroke="#37424E" strokeWidth="1.5" />
                    <line x1={px} y1={BEAM_Y - 40} x2={px} y2={BEAM_Y + 40} stroke="#37424E" strokeWidth="3" />
                    <text x={px + (left ? 10 : -10)} y={BEAM_Y - 46} textAnchor={left ? "start" : "end"} fontSize="12" fontWeight="600" fill={MUTE}>
                      Fixed
                    </text>
                  </g>
                );
              }
              const baseY = BEAM_Y + BEAM_T / 2;
              const triBot = baseY + 22;
              return (
                <g key={s.id}>
                  <polygon
                    points={`${px},${baseY} ${px - 13},${triBot} ${px + 13},${triBot}`}
                    fill="#FFFFFF" stroke="#37424E" strokeWidth="2" strokeLinejoin="round"
                  />
                  {s.type === "roller" && (
                    <>
                      <circle cx={px - 6.5} cy={triBot + 5} r="4" fill="#FFFFFF" stroke="#37424E" strokeWidth="1.8" />
                      <circle cx={px + 6.5} cy={triBot + 5} r="4" fill="#FFFFFF" stroke="#37424E" strokeWidth="1.8" />
                    </>
                  )}
                  {/* ground line + hatch */}
                  <line x1={px - 20} y1={triBot + (s.type === "roller" ? 10 : 0)} x2={px + 20} y2={triBot + (s.type === "roller" ? 10 : 0)} stroke="#37424E" strokeWidth="2" />
                  <rect x={px - 20} y={triBot + (s.type === "roller" ? 10 : 0)} width="40" height="7" fill="url(#groundHatch)" />
                  {/* drag handle */}
                  <circle
                    cx={px} cy={baseY + 11} r="14" fill="transparent"
                    className="cursor-ew-resize focus:outline-none"
                    tabIndex={0} role="slider"
                    aria-label={`${s.type === "pin" ? "Pin" : "Roller"} support position`}
                    aria-valuemin={0} aria-valuemax={L} aria-valuenow={s.pos}
                    aria-valuetext={`${fmt(s.pos, 2)} meters`}
                    onPointerDown={(e) => beginDrag(e, "support", s.id)}
                    onFocus={() => setFocusPos(s.pos)}
                    onKeyDown={(e) => nudgeKey(e, (v) => setSupportPos(s.id, v), s.pos)}
                  />
                  <circle cx={px} cy={baseY + 11} r="4" fill={ACCENT} className="pointer-events-none" />
                </g>
              );
            })}

            {/* reactions (values under supports) */}
            {beamState.reactions.map((r) => (
              <text key={r.id}
                x={clampLabelX(xPix(r.pos))} y={BEAM_Y + 56} textAnchor="middle"
                fontSize="12" fontWeight="600" fill={SHEAR_POS}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                stroke="#FFFFFF" strokeWidth="3.5" paintOrder="stroke">
                ↑ R = {fmt(r.R)} kN
              </text>
            ))}

            {/* point loads — arrows track the deflected surface */}
            {loads.filter((l) => l.type === "point").map((load) => {
              const surfY = deflY(load.pos) - BEAM_T / 2;
              const h = arrowH(load.mag, 0.5, 30, 34, 62);
              const topY = Math.max(Math.min(surfY - h, BEAM_Y - 34), 26);
              const px = xPix(load.pos);
              return (
                <g key={load.id}>
                  <line x1={px} y1={topY} x2={px} y2={surfY - 2} stroke={POINT_C} strokeWidth="3" markerEnd="url(#arrowPoint)" />
                  <text x={clampLabelX(px)} y={topY - 8} textAnchor="middle" fontSize="13" fontWeight="700"
                    fill={POINT_C} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    stroke="#FFFFFF" strokeWidth="4" paintOrder="stroke">
                    {fmt(load.mag, 1)} kN
                  </text>
                  <circle
                    cx={px} cy={topY} r="13" fill="transparent"
                    className="cursor-ew-resize focus:outline-none"
                    tabIndex={0} role="slider"
                    aria-label="Point load position"
                    aria-valuemin={0} aria-valuemax={L} aria-valuenow={load.pos}
                    aria-valuetext={`${fmt(load.pos, 2)} meters, ${fmt(load.mag, 1)} kilonewtons`}
                    onPointerDown={(e) => beginDrag(e, "point", load.id)}
                    onFocus={() => setFocusPos(load.pos)}
                    onKeyDown={(e) => nudgeKey(e, (v) => setPointPos(load.id, v), load.pos)}
                  />
                  <circle cx={px} cy={topY} r="5" fill="#FFFFFF" stroke={POINT_C} strokeWidth="2.5" className="pointer-events-none" />
                </g>
              );
            })}

            {/* UDLs — bar with arrows down to the deflected surface */}
            {loads.filter((l) => l.type === "udl").map((load) => {
              const s = Math.min(load.start, load.end);
              const e = Math.max(load.start, load.end);
              const barY = BEAM_Y - arrowH(load.mag, 0.5, 15, 30, 56);
              const x0 = xPix(s), x1 = xPix(e);
              const count = Math.max(3, Math.round((e - s) / 0.45));
              const arrows = [];
              for (let k = 0; k <= count; k++) {
                const xm = s + (k / count) * (e - s);
                const x = xPix(xm);
                const tipY = Math.max(deflY(xm) - BEAM_T / 2 - 2, barY + 10);
                arrows.push(
                  <line key={k} x1={x} y1={barY} x2={x} y2={tipY}
                    stroke={UDL_C} strokeWidth="1.8" markerEnd="url(#arrowUdl)" />
                );
              }
              return (
                <g key={load.id}>
                  <line x1={x0} y1={barY} x2={x1} y2={barY} stroke={UDL_C} strokeWidth="2.5" />
                  {arrows}
                  <text x={clampLabelX((x0 + x1) / 2)} y={barY - 8} textAnchor="middle" fontSize="13" fontWeight="700"
                    fill={UDL_C} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    stroke="#FFFFFF" strokeWidth="4" paintOrder="stroke">
                    {fmt(load.mag, 1)} kN/m
                  </text>
                  {[["udlStart", s, "Distributed load start"], ["udlEnd", e, "Distributed load end"]].map(([kind, xv, label]) => (
                    <g key={kind}>
                      <circle
                        cx={xPix(xv)} cy={barY} r="13" fill="transparent"
                        className="cursor-ew-resize focus:outline-none"
                        tabIndex={0} role="slider"
                        aria-label={label}
                        aria-valuemin={0} aria-valuemax={L} aria-valuenow={xv}
                        aria-valuetext={`${fmt(xv, 2)} meters`}
                        onPointerDown={(ev) => beginDrag(ev, kind, load.id)}
                        onFocus={() => setFocusPos(xv)}
                        onKeyDown={(ev) =>
                          nudgeKey(ev, (v) => (kind === "udlStart" ? setUdlStart(load.id, v) : setUdlEnd(load.id, v)), xv)
                        }
                      />
                      <rect x={xPix(xv) - 4.5} y={barY - 4.5} width="9" height="9" rx="2"
                        fill="#FFFFFF" stroke={UDL_C} strokeWidth="2.5" className="pointer-events-none" />
                    </g>
                  ))}
                </g>
              );
            })}

            {/* max deflection marker */}
            {Math.abs(maxD.value) > 1e-6 && (
              <g className="pointer-events-none">
                <circle cx={xPix(maxD.pos)} cy={deflY(maxD.pos)} r="4.5" fill="#FFFFFF" stroke={ACCENT} strokeWidth="2.5" />
                <text x={clampLabelX(xPix(maxD.pos))} y={deflY(maxD.pos) + BEAM_T / 2 + 18} textAnchor="middle"
                  fontSize="12.5" fontWeight="700" fill={ACCENT}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  stroke="#FFFFFF" strokeWidth="4" paintOrder="stroke">
                  δmax @ {fmt(maxD.pos, 2)} m
                </text>
              </g>
            )}

            {/* dimension ruler */}
            <line x1={xPix(0)} y1={RULER_Y} x2={xPix(L)} y2={RULER_Y} stroke={MUTE} strokeWidth="1.2" />
            {[0, 1, 2, 3, 4, 5, 6].map((m) => (
              <g key={m}>
                <line x1={xPix(m)} y1={RULER_Y - 4} x2={xPix(m)} y2={RULER_Y + 4} stroke={MUTE} strokeWidth="1.2" />
                <text x={xPix(m)} y={RULER_Y + 18} textAnchor="middle" fontSize="12" fill={MUTE}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
                  {m}
                </text>
              </g>
            ))}
            <text x={SVG_W - MARGIN_R} y={RULER_Y + 18} textAnchor="end" fontSize="12" fill={MUTE}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">m</text>
          </svg>

          {/* --- SFD --- */}
          <div className="mt-4 border-t border-[#EDF0F2] pt-3">
            {sectionLabel("Shear force diagram", <span className="text-[11px] text-[#8A94A0]">V(x), kN</span>)}
            <svg viewBox={`0 0 ${SVG_W} ${DIAG_H}`} className="w-full select-none" role="img"
              aria-label={`Shear force diagram. Maximum shear ${fmt(maxV.value)} kilonewtons at ${fmt(maxV.pos, 2)} meters.`}>
              {meterGrid(DIAG_H)}
              <line x1={MARGIN_L} y1={DIAG_BASE} x2={SVG_W - MARGIN_R} y2={DIAG_BASE} stroke="#C4CCD2" strokeWidth="1.2" />
              <text x={MARGIN_L - 8} y={DIAG_BASE + 4} textAnchor="end" fontSize="11.5" fill={MUTE}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">0</text>
              {vSegs.map((sg, i) => (
                <polygon key={i}
                  points={sg.pts.map((p) => p.join(",")).join(" ")}
                  fill={sg.sign > 0 ? SHEAR_POS : POINT_C} fillOpacity="0.22"
                  stroke={sg.sign > 0 ? SHEAR_POS : POINT_C} strokeWidth="2.25" strokeLinejoin="round"
                />
              ))}
              {diagramSignKey("+ V", SHEAR_POS, "− V", POINT_C)}
              {guideLine(DIAG_H)}
              {peakMarker(xPix(maxV.pos), DIAG_BASE - maxV.value * vScale,
                `Vmax = ${fmt(maxV.value)} kN`, maxV.value >= 0 ? SHEAR_POS : POINT_C)}
            </svg>
          </div>

          {/* --- BMD --- */}
          <div className="mt-4 border-t border-[#EDF0F2] pt-3">
            {sectionLabel("Bending moment diagram", <span className="text-[11px] text-[#8A94A0]">M(x), kN·m</span>)}
            <svg viewBox={`0 0 ${SVG_W} ${DIAG_H}`} className="w-full select-none" role="img"
              aria-label={`Bending moment diagram. Maximum moment ${fmt(maxM.value)} kilonewton meters at ${fmt(maxM.pos, 2)} meters.`}>
              {meterGrid(DIAG_H)}
              <line x1={MARGIN_L} y1={DIAG_BASE} x2={SVG_W - MARGIN_R} y2={DIAG_BASE} stroke="#C4CCD2" strokeWidth="1.2" />
              <text x={MARGIN_L - 8} y={DIAG_BASE + 4} textAnchor="end" fontSize="11.5" fill={MUTE}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">0</text>
              {mSegs.map((sg, i) => (
                <polygon key={i}
                  points={sg.pts.map((p) => p.join(",")).join(" ")}
                  fill={sg.sign > 0 ? MOM_POS : UDL_C} fillOpacity="0.22"
                  stroke={sg.sign > 0 ? MOM_POS : UDL_C} strokeWidth="2.25" strokeLinejoin="round"
                />
              ))}
              {diagramSignKey("+ sagging", MOM_POS, "− hogging", UDL_C)}
              {guideLine(DIAG_H)}
              {peakMarker(xPix(maxM.pos), DIAG_BASE - maxM.value * mScale,
                `Mmax = ${fmt(maxM.value)} kN·m`, maxM.value >= 0 ? MOM_POS : UDL_C)}
            </svg>
          </div>
        </div>

        {/* ===================== readout strip ===================== */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[#E2E6E9] bg-white px-3 py-2.5 shadow-sm">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#8A94A0]">Reactions</p>
            {beamState.reactions.map((r) => (
              <p key={r.id} className="font-mono text-[13px] leading-5 text-[#1B2430]">
                {fmt(r.R)} kN <span className="text-[#8A94A0]">@ {fmt(r.pos, 1)} m</span>
              </p>
            ))}
            {isCantilever && (
              <p className="font-mono text-[13px] leading-5 text-[#1B2430]">
                M<span className="text-[#8A94A0]">fix</span> = {fmt(beamState.Mx[idxOf(beamState.fixedEnd.pos)])} kN·m
              </p>
            )}
          </div>
          <div className="rounded-xl border border-[#E2E6E9] bg-white px-3 py-2.5 shadow-sm">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#8A94A0]">Max shear</p>
            <p className="font-mono text-[15px] font-semibold text-[#1B2430]">{fmt(maxV.value)} kN</p>
            <p className="font-mono text-[12px] text-[#8A94A0]">at x = {fmt(maxV.pos, 2)} m</p>
          </div>
          <div className="rounded-xl border border-[#E2E6E9] bg-white px-3 py-2.5 shadow-sm">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#8A94A0]">Max moment</p>
            <p className="font-mono text-[15px] font-semibold text-[#1B2430]">{fmt(maxM.value)} kN·m</p>
            <p className="font-mono text-[12px] text-[#8A94A0]">at x = {fmt(maxM.pos, 2)} m</p>
          </div>
          <div className="rounded-xl border border-[#E2E6E9] bg-white px-3 py-2.5 shadow-sm">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#8A94A0]">Max deflection</p>
            <p className="font-mono text-[15px] font-semibold text-[#1B2430]">{fmt(maxD.value, 2)} <span className="text-[12px] font-normal text-[#8A94A0]">rel.</span></p>
            <p className="font-mono text-[12px] text-[#8A94A0]">at x = {fmt(maxD.pos, 2)} m</p>
          </div>
        </div>

        {/* ===================== controls ===================== */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Supports */}
          <div className="rounded-2xl border border-[#E2E6E9] bg-white p-4 shadow-sm">
            <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6672]">Supports</h2>
            {isCantilever && (
              <p className="mt-1 text-xs text-[#8A94A0]">
                Cantilever mode — the second support is inactive until its type is changed back.
              </p>
            )}
            <div className="mt-2.5 space-y-2.5">
              {supports.map((s, i) => (
                <div key={s.id} className="flex items-end gap-2 rounded-xl bg-[#F6F8F9] p-2.5">
                  <label className="flex-1 text-xs font-medium text-[#5B6672]">
                    Support {i + 1} type
                    <select
                      value={s.type}
                      onChange={(e) => setSupportType(s.id, e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 text-sm text-[#1B2430] focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]"
                      aria-label={`Support ${i + 1} type`}
                    >
                      <option value="pin">Pin</option>
                      <option value="roller">Roller</option>
                      <option value="fixed">Fixed (end)</option>
                    </select>
                  </label>
                  <label className="w-28 text-xs font-medium text-[#5B6672]">
                    Position (m)
                    <input
                      type="number" step="0.1" min="0" max={L}
                      value={fmt(s.pos, 2)}
                      disabled={s.type === "fixed"}
                      onChange={(e) => setSupportPos(s.id, parseFloat(e.target.value) || 0)}
                      className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm text-[#1B2430] disabled:bg-[#EDF0F2] disabled:text-[#8A94A0] focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]"
                      aria-label={`Support ${i + 1} position in meters`}
                    />
                  </label>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-[#8A94A0]">
              Tip: with a handle focused, use ← → to nudge (Shift for 0.5 m steps).
            </p>
          </div>

          {/* Loads */}
          <div className="rounded-2xl border border-[#E2E6E9] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#5B6672]">Loads</h2>
              <div className="flex gap-1.5">
                <button
                  onClick={addPointLoad}
                  disabled={loads.filter((l) => l.type === "point").length >= 3}
                  className="rounded-lg bg-[#2E6F8E] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-[#24586F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E] focus-visible:ring-offset-1 disabled:opacity-40"
                >
                  + Point
                </button>
                <button
                  onClick={addUdl}
                  disabled={loads.filter((l) => l.type === "udl").length >= 2}
                  className="rounded-lg bg-[#2E6F8E] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-[#24586F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E] focus-visible:ring-offset-1 disabled:opacity-40"
                >
                  + Distributed
                </button>
              </div>
            </div>

            <div className="mt-2.5 space-y-2.5">
              {loads.length === 0 && (
                <p className="rounded-xl bg-[#F6F8F9] p-3 text-center text-xs text-[#8A94A0]">
                  No loads on the beam — add one to see shear and moment.
                </p>
              )}
              {loads.map((l) =>
                l.type === "point" ? (
                  <div key={l.id} className="rounded-xl bg-[#F6F8F9] p-2.5">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[#B65C3A]">
                        <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-[#B65C3A]" />
                        Point load
                      </span>
                      <button
                        onClick={() => removeLoad(l.id)}
                        aria-label="Remove point load"
                        className="rounded-md px-1.5 text-sm leading-5 text-[#8A94A0] hover:bg-[#EDE1DB] hover:text-[#B65C3A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E]"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <label className="flex-1 text-xs font-medium text-[#5B6672]">
                        Position (m)
                        <input type="number" step="0.1" min="0" max={L} value={fmt(l.pos, 2)}
                          onChange={(e) => setPointPos(l.id, parseFloat(e.target.value) || 0)}
                          className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]" />
                      </label>
                      <label className="flex-1 text-xs font-medium text-[#5B6672]">
                        Magnitude (kN)
                        <input type="number" step="0.5" min="0.5" max="30" value={fmt(l.mag, 1)}
                          onChange={(e) => setPointMag(l.id, parseFloat(e.target.value) || 0)}
                          className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]" />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div key={l.id} className="rounded-xl bg-[#F6F8F9] p-2.5">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-[#A2761F]">
                        <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm bg-[#C08A2E]" />
                        Distributed load
                      </span>
                      <button
                        onClick={() => removeLoad(l.id)}
                        aria-label="Remove distributed load"
                        className="rounded-md px-1.5 text-sm leading-5 text-[#8A94A0] hover:bg-[#EFE6D4] hover:text-[#A2761F] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2E6F8E]"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <label className="flex-1 text-xs font-medium text-[#5B6672]">
                        Start (m)
                        <input type="number" step="0.1" min="0" max={L} value={fmt(l.start, 2)}
                          onChange={(e) => setUdlStart(l.id, parseFloat(e.target.value) || 0)}
                          className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]" />
                      </label>
                      <label className="flex-1 text-xs font-medium text-[#5B6672]">
                        End (m)
                        <input type="number" step="0.1" min="0" max={L} value={fmt(l.end, 2)}
                          onChange={(e) => setUdlEnd(l.id, parseFloat(e.target.value) || 0)}
                          className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]" />
                      </label>
                      <label className="flex-1 text-xs font-medium text-[#5B6672]">
                        Intensity (kN/m)
                        <input type="number" step="0.5" min="0.5" max="15" value={fmt(l.mag, 1)}
                          onChange={(e) => setUdlMag(l.id, parseFloat(e.target.value) || 0)}
                          className="mt-1 block w-full rounded-lg border border-[#D7DDE1] bg-white px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#2E6F8E]" />
                      </label>
                    </div>
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {/* caveat */}
        <p className="mt-3 text-xs leading-relaxed text-[#8A94A0]">
          Deflection is drawn exaggerated and in relative units (EI = 1). This tool is for understanding the
          <em> shape</em> of the response and <em>where the peaks land</em> — it is not a substitute for real
          structural calculation.
        </p>
      </div>
    </div>
  );
}
