import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AutomatonMachine } from '../compiler/AshAnalyzer';
import { escapeAshSymbol } from '../compiler/AshLexer';
import {
  computeAutoLayout,
  GRID_TILE_SIZE,
  Point2D,
  SimulationVerdict,
  snapToGrid,
} from '../engine/AutomataAlgorithms';

export interface GraphCanvasProps {
  machine: AutomatonMachine | null;
  isBlankSource: boolean;
  activeStateSet: ReadonlySet<string>;
  traversedEdgeIds: ReadonlySet<string>;
  isInitialStep: boolean;
  verdict: SimulationVerdict;
  layoutResetNonce: number;
  onSelectStateInCode?: (stateId: string) => void;
}

interface EdgeLabelChip {
  id: string;
  display: string;
  isTraversed: boolean;
}

interface GroupedEdge {
  key: string;
  source: string;
  target: string;
  isSelfLoop: boolean;
  hasReverse: boolean;
  chips: EdgeLabelChip[];
  anyTraversed: boolean;
}

const NODE_RADIUS = 26;
const ACCEPT_INNER_RADIUS = 21;

export const GraphCanvas: React.FC<GraphCanvasProps> = ({
  machine,
  isBlankSource,
  activeStateSet,
  traversedEdgeIds,
  isInitialStep,
  verdict,
  layoutResetNonce,
  onSelectStateInCode,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 860,
    height: 520,
  });
  const [positions, setPositions] = useState<Record<string, Point2D>>({});
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);

  const [dragState, setDragState] = useState<
    | { mode: 'node'; stateId: string; offsetX: number; offsetY: number }
    | { mode: 'pan'; startClientX: number; startClientY: number; origPanX: number; origPanY: number }
    | null
  >(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setCanvasSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const prevMachineKeyRef = useRef<string>('');

  useEffect(() => {
    if (!machine) return;
    const machineIdentity = `${machine.name}::${layoutResetNonce}`;
    setPositions((prev) => {
      const freshLayout = computeAutoLayout(machine, canvasSize.width, canvasSize.height);
      if (prevMachineKeyRef.current !== machineIdentity) {
        prevMachineKeyRef.current = machineIdentity;
        setPan({ x: 0, y: 0 });
        setZoom(1);
        return freshLayout;
      }
      const merged: Record<string, Point2D> = {};
      for (const s of machine.states) {
        merged[s] =
          prev[s] ??
          freshLayout[s] ?? {
            x: snapToGrid(canvasSize.width / 2),
            y: snapToGrid(canvasSize.height / 2),
          };
      }
      return merged;
    });
  }, [machine, layoutResetNonce, canvasSize.width, canvasSize.height]);

  const handleFitView = useCallback(() => {
    if (!machine || machine.states.length === 0) {
      setPan({ x: 0, y: 0 });
      setZoom(1);
      return;
    }
    const pts = machine.states
      .map((s) => positions[s])
      .filter((p): p is Point2D => Boolean(p));
    if (pts.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x - 85);
      maxX = Math.max(maxX, p.x + 85);
      minY = Math.min(minY, p.y - 95);
      maxY = Math.max(maxY, p.y + 75);
    }

    const boxW = Math.max(180, maxX - minX);
    const boxH = Math.max(180, maxY - minY);
    const nextZoom = Math.max(
      0.45,
      Math.min(1.35, Math.min((canvasSize.width - 80) / boxW, (canvasSize.height - 80) / boxH))
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    setZoom(nextZoom);
    setPan({
      x: canvasSize.width / 2 - cx * nextZoom,
      y: canvasSize.height / 2 - cy * nextZoom,
    });
  }, [machine, positions, canvasSize]);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = svgRef.current?.getBoundingClientRect();
      const localX = clientX - (rect?.left ?? 0);
      const localY = clientY - (rect?.top ?? 0);
      return {
        x: (localX - pan.x) / zoom,
        y: (localY - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom]
  );

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>): void => {
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.35, Math.min(2.5, zoom * factor));
    const scaleRatio = nextZoom / zoom;

    setPan({
      x: cursorX - (cursorX - pan.x) * scaleRatio,
      y: cursorY - (cursorY - pan.y) * scaleRatio,
    });
    setZoom(nextZoom);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0) return;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    setDragState({
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    });
  };

  const handleNodePointerDown = (
    e: React.PointerEvent<SVGGElement>,
    stateId: string
  ): void => {
    e.stopPropagation();
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    const world = clientToWorld(e.clientX, e.clientY);
    const nodePos = positions[stateId] ?? { x: 0, y: 0 };
    setDragState({
      mode: 'node',
      stateId,
      offsetX: nodePos.x - world.x,
      offsetY: nodePos.y - world.y,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (!dragState) return;
    if (dragState.mode === 'pan') {
      const dx = e.clientX - dragState.startClientX;
      const dy = e.clientY - dragState.startClientY;
      setPan({
        x: dragState.origPanX + dx,
        y: dragState.origPanY + dy,
      });
    } else if (dragState.mode === 'node') {
      const world = clientToWorld(e.clientX, e.clientY);
      const rawX = world.x + dragState.offsetX;
      const rawY = world.y + dragState.offsetY;
      // Hold Shift to temporarily bypass snap, or use snapEnabled toggle
      const shouldSnap = snapEnabled && !e.shiftKey;
      const nextX = shouldSnap ? snapToGrid(rawX, GRID_TILE_SIZE) : rawX;
      const nextY = shouldSnap ? snapToGrid(rawY, GRID_TILE_SIZE) : rawY;
      setPositions((prev) => ({
        ...prev,
        [dragState.stateId]: { x: nextX, y: nextY },
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>): void => {
    if (dragState) {
      if (svgRef.current?.hasPointerCapture(e.pointerId)) {
        svgRef.current.releasePointerCapture(e.pointerId);
      }
      setDragState(null);
    }
  };

  const groupedEdges = useMemo<GroupedEdge[]>(() => {
    if (!machine) return [];
    const pairSet = new Set<string>();
    for (const t of machine.transitions) {
      if (t.source !== t.target) {
        pairSet.add(`${t.source}\u0000${t.target}`);
      }
    }

    const map = new Map<string, GroupedEdge>();
    for (const t of machine.transitions) {
      const key = `${t.source}\u0000${t.target}`;
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          source: t.source,
          target: t.target,
          isSelfLoop: t.source === t.target,
          hasReverse: t.source !== t.target && pairSet.has(`${t.target}\u0000${t.source}`),
          chips: [],
          anyTraversed: false,
        };
        map.set(key, group);
      }
      const isTraversed = traversedEdgeIds.has(t.id);
      if (isTraversed) {
        group.anyTraversed = true;
      }
      const display = t.isEpsilon
        ? 'ε'
        : t.symbol === ' '
          ? '␣'
          : escapeAshSymbol(t.symbol);
      group.chips.push({
        id: t.id,
        display,
        isTraversed,
      });
    }

    return Array.from(map.values());
  }, [machine, traversedEdgeIds]);

  const acceptSet = useMemo(() => new Set(machine?.accept ?? []), [machine]);

  const getSelfLoopAngle = useCallback(
    (stateId: string): number => {
      if (!machine) return -Math.PI / 2;
      const u = positions[stateId];
      if (!u) return -Math.PI / 2;

      const incidentAngles: number[] = [];
      for (const t of machine.transitions) {
        if (t.source === t.target) continue;
        if (t.source === stateId || t.target === stateId) {
          const otherId = t.source === stateId ? t.target : t.source;
          const v = positions[otherId];
          if (v) {
            incidentAngles.push(Math.atan2(v.y - u.y, v.x - u.x));
          }
        }
      }
      if (stateId === machine.start) {
        incidentAngles.push(Math.PI);
      }

      const candidates = [-Math.PI / 2, Math.PI / 2, 0, -Math.PI * 0.72, -Math.PI * 0.28];
      let bestAngle = -Math.PI / 2;
      let bestClearance = -1;

      for (const cand of candidates) {
        if (incidentAngles.length === 0) return cand;
        let minDiff = Infinity;
        for (const inc of incidentAngles) {
          let diff = Math.abs(cand - inc);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          minDiff = Math.min(minDiff, diff);
        }
        if (cand === -Math.PI / 2 && minDiff > 0.72) {
          return cand;
        }
        if (minDiff > bestClearance) {
          bestClearance = minDiff;
          bestAngle = cand;
        }
      }

      return bestAngle;
    },
    [machine, positions]
  );

  const computeCurveOffset = useCallback(
    (edge: GroupedEdge, src: Point2D, tgt: Point2D): number => {
      if (edge.hasReverse) {
        return 34;
      }
      if (!machine) return 0;

      const dx = tgt.x - src.x;
      const dy = tgt.y - src.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1) return 0;

      for (const s of machine.states) {
        if (s === edge.source || s === edge.target) continue;
        const p = positions[s];
        if (!p) continue;
        const tProj = ((p.x - src.x) * dx + (p.y - src.y) * dy) / lenSq;
        if (tProj > 0.12 && tProj < 0.88) {
          const projX = src.x + tProj * dx;
          const projY = src.y + tProj * dy;
          const dist = Math.hypot(p.x - projX, p.y - projY);
          if (dist < NODE_RADIUS + 24) {
            return dx < 0 ? 96 : -96;
          }
        }
      }
      return 0;
    },
    [machine, positions]
  );

  const minorGrid = GRID_TILE_SIZE * zoom;
  const majorGrid = GRID_TILE_SIZE * 4 * zoom;

  return (
    <div
      ref={containerRef}
      className="relative flex-1 min-h-0 bg-white overflow-hidden select-none"
    >
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        onWheel={handleWheel}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`block w-full h-full touch-none ${
          dragState?.mode === 'pan'
            ? 'cursor-grabbing'
            : dragState?.mode === 'node'
              ? 'cursor-move'
              : 'cursor-grab'
        }`}
      >
        <defs>
          {/* Squared Tile Graph-Paper Grid Pattern */}
          <pattern
            id="minor-tile-grid"
            width={minorGrid}
            height={minorGrid}
            patternUnits="userSpaceOnUse"
            x={pan.x}
            y={pan.y}
          >
            <path
              d={`M ${minorGrid} 0 L 0 0 0 ${minorGrid}`}
              fill="none"
              stroke="#eaedf1"
              strokeWidth="1"
            />
          </pattern>

          <pattern
            id="major-tile-grid"
            width={majorGrid}
            height={majorGrid}
            patternUnits="userSpaceOnUse"
            x={pan.x}
            y={pan.y}
          >
            <rect width={majorGrid} height={majorGrid} fill="url(#minor-tile-grid)" />
            <path
              d={`M ${majorGrid} 0 L 0 0 0 ${majorGrid}`}
              fill="none"
              stroke="#dbe1e8"
              strokeWidth="1"
            />
          </pattern>

          <marker
            id="arrow-default"
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#4b5563" />
          </marker>

          <marker
            id="arrow-orange"
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.2 L 9.2 5 L 0 8.8 z" fill="#ea580c" />
          </marker>
        </defs>

        {/* Squared Tile Background */}
        <rect width="100%" height="100%" fill="url(#major-tile-grid)" />

        {machine && (
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Incoming start arrow */}
            {positions[machine.start] && (
              <g className="pointer-events-none">
                <line
                  x1={positions[machine.start].x - NODE_RADIUS - 46}
                  y1={positions[machine.start].y}
                  x2={positions[machine.start].x - NODE_RADIUS - 3}
                  y2={positions[machine.start].y}
                  stroke={isInitialStep ? '#ea580c' : '#4b5563'}
                  strokeWidth={isInitialStep ? 2.2 : 1.5}
                  markerEnd={isInitialStep ? 'url(#arrow-orange)' : 'url(#arrow-default)'}
                />
                <text
                  x={positions[machine.start].x - NODE_RADIUS - 52}
                  y={positions[machine.start].y + 4}
                  textAnchor="end"
                  className="font-mono text-[11px]"
                  fill={isInitialStep ? '#c2410c' : '#4b5563'}
                >
                  start
                </text>
              </g>
            )}

            {/* Bezier Transitions */}
            {[...groupedEdges]
              .sort((a, b) => Number(a.anyTraversed) - Number(b.anyTraversed))
              .map((edge) => {
                const src = positions[edge.source];
                const tgt = positions[edge.target];
                if (!src || !tgt) return null;

                const strokeColor = edge.anyTraversed ? '#ea580c' : '#57606a';
                const strokeWidth = edge.anyTraversed ? 2.4 : 1.55;
                const markerEnd = edge.anyTraversed
                  ? 'url(#arrow-orange)'
                  : 'url(#arrow-default)';

                let pathD = '';
                let labelX = 0;
                let labelY = 0;

                if (edge.isSelfLoop) {
                  const theta = getSelfLoopAngle(edge.source);
                  const spreadAngle = 0.42;
                  const theta1 = theta - spreadAngle;
                  const theta2 = theta + spreadAngle;

                  const sx = src.x + NODE_RADIUS * Math.cos(theta1);
                  const sy = src.y + NODE_RADIUS * Math.sin(theta1);
                  const ex = src.x + (NODE_RADIUS + 3) * Math.cos(theta2);
                  const ey = src.y + (NODE_RADIUS + 3) * Math.sin(theta2);

                  const loopOut = NODE_RADIUS + 46;
                  const loopSpread = 28;
                  const nx = -Math.sin(theta);
                  const ny = Math.cos(theta);

                  const c1x = src.x + loopOut * Math.cos(theta) - loopSpread * nx;
                  const c1y = src.y + loopOut * Math.sin(theta) - loopSpread * ny;
                  const c2x = src.x + loopOut * Math.cos(theta) + loopSpread * nx;
                  const c2y = src.y + loopOut * Math.sin(theta) + loopSpread * ny;

                  pathD = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${ex} ${ey}`;
                  labelX =
                    0.125 * sx +
                    0.375 * c1x +
                    0.375 * c2x +
                    0.125 * ex +
                    Math.cos(theta) * 14;
                  labelY =
                    0.125 * sy +
                    0.375 * c1y +
                    0.375 * c2y +
                    0.125 * ey +
                    Math.sin(theta) * 14;
                } else {
                  const dx = tgt.x - src.x;
                  const dy = tgt.y - src.y;
                  const dist = Math.hypot(dx, dy);
                  if (dist < 1) return null;

                  const ux = dx / dist;
                  const uy = dy / dist;
                  const nx = -uy;
                  const ny = ux;

                  const curveOffset = computeCurveOffset(edge, src, tgt);
                  const cxMid = (src.x + tgt.x) / 2 + nx * curveOffset;
                  const cyMid = (src.y + tgt.y) / 2 + ny * curveOffset;

                  const sdx = cxMid - src.x;
                  const sdy = cyMid - src.y;
                  const sLen = Math.max(1, Math.hypot(sdx, sdy));
                  const sx = src.x + (sdx / sLen) * NODE_RADIUS;
                  const sy = src.y + (sdy / sLen) * NODE_RADIUS;

                  const tdx = tgt.x - cxMid;
                  const tdy = tgt.y - cyMid;
                  const tLen = Math.max(1, Math.hypot(tdx, tdy));
                  const ex = tgt.x - (tdx / tLen) * (NODE_RADIUS + 3);
                  const ey = tgt.y - (tdy / tLen) * (NODE_RADIUS + 3);

                  pathD = `M ${sx} ${sy} Q ${cxMid} ${cyMid} ${ex} ${ey}`;
                  labelX = 0.25 * sx + 0.5 * cxMid + 0.25 * ex;
                  labelY = 0.25 * sy + 0.5 * cyMid + 0.25 * ey;
                }

                const combinedText = edge.chips.map((c) => c.display).join(', ');
                const pillWidth = Math.max(22, combinedText.length * 7.4 + 12);

                return (
                  <g key={edge.key} className="pointer-events-none">
                    <path
                      d={pathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeWidth}
                      markerEnd={markerEnd}
                    />

                    <g transform={`translate(${labelX}, ${labelY})`}>
                      <rect
                        x={-pillWidth / 2}
                        y={-10}
                        width={pillWidth}
                        height={20}
                        rx={3}
                        fill={edge.anyTraversed ? '#fff7ed' : '#ffffff'}
                        stroke={edge.anyTraversed ? '#ea580c' : '#b8c0c8'}
                        strokeWidth={1}
                      />
                      <text
                        x={0}
                        y={4}
                        textAnchor="middle"
                        className="font-mono text-[11px]"
                        fill="#1f2328"
                      >
                        {edge.chips.map((chip, idx) => (
                          <tspan
                            key={chip.id}
                            fill={chip.isTraversed ? '#c2410c' : '#1f2328'}
                            fontWeight={chip.isTraversed ? 700 : 500}
                          >
                            {idx > 0 ? ', ' : ''}
                            {chip.display}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  </g>
                );
              })}

            {/* State Nodes */}
            {machine.states.map((stateId) => {
              const pos = positions[stateId];
              if (!pos) return null;
              const isActive = activeStateSet.has(stateId);
              const isAccept = acceptSet.has(stateId);
              const isAcceptedFinalNode = isActive && isAccept && verdict === 'ACCEPTED';

              const strokeColor = isAcceptedFinalNode
                ? '#16a34a'
                : isActive
                  ? '#ea580c'
                  : '#2f353d';
              const fillColor = isAcceptedFinalNode
                ? '#dcfce7'
                : isActive
                  ? '#ffedd5'
                  : '#ffffff';
              const textColor = isAcceptedFinalNode
                ? '#14532d'
                : isActive
                  ? '#9a3412'
                  : '#111111';

              const fontSize =
                stateId.length <= 4 ? 13 : stateId.length <= 7 ? 11 : 9.5;

              return (
                <g
                  key={stateId}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onPointerDown={(e) => handleNodePointerDown(e, stateId)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectStateInCode?.(stateId);
                  }}
                  className="cursor-pointer"
                >
                  <title>{`State ${stateId} (drag to snap to grid, double-click to locate in code)`}</title>
                  <circle
                    r={NODE_RADIUS}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={isActive ? 2.4 : 1.7}
                  />

                  {isAccept && (
                    <circle
                      r={ACCEPT_INNER_RADIUS}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isActive ? 1.7 : 1.3}
                    />
                  )}

                  <text
                    x={0}
                    y={fontSize * 0.34}
                    textAnchor="middle"
                    fontSize={fontSize}
                    fontWeight={isActive ? 700 : 500}
                    fill={textColor}
                    className="font-mono pointer-events-none"
                  >
                    {stateId.length > 10 ? `${stateId.slice(0, 9)}…` : stateId}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>

      {/* Empty / Error Overlay on top of Squared Tile Background */}
      {!machine && (
        <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
          <div className="max-w-md bg-white/95 border border-[#c4ccd4] rounded px-5 py-4 text-center space-y-1.5 shadow-xs">
            {isBlankSource ? (
              <>
                <div className="text-sm font-semibold text-[#1f2328]">No automaton loaded</div>
                <div className="text-xs text-[#4b5563] leading-relaxed">
                  Write a <code className="bg-[#f3f4f6] px-1 py-0.5 rounded">dfa</code>,{' '}
                  <code className="bg-[#f3f4f6] px-1 py-0.5 rounded">nfa</code>, or{' '}
                  <code className="bg-[#f3f4f6] px-1 py-0.5 rounded">regex</code> in the editor,
                  import a <code className="bg-[#f3f4f6] px-1 py-0.5 rounded">.ash</code> file,
                  or choose an example above.
                </div>
              </>
            ) : (
              <div className="text-xs font-mono text-[#b91c1c]">
                Fix compiler errors in the editor to display the state diagram.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top-Left Machine Readout */}
      {machine && (
        <div className="absolute top-2.5 left-3 px-2.5 py-1 bg-white/95 border border-[#c4ccd4] rounded text-xs text-[#4b5563] pointer-events-none">
          <span className="font-semibold text-[#1f2328]">{machine.name}</span>{' '}
          <span>
            ({machine.originType === 'REGEX' ? 'Regex NFA' : machine.machineType})
          </span>
          <span className="mx-2 text-[#c4ccd4]">|</span>
          <span>Current states: </span>
          <span className="font-mono font-semibold text-[#c2410c]">
            {activeStateSet.size > 0
              ? `{${Array.from(activeStateSet).join(', ')}}`
              : '∅ (stuck)'}
          </span>
        </div>
      )}

      {/* Bottom-Right Snap Toggle + Zoom Controls (Plain Text, No Icons) */}
      <div className="absolute bottom-2.5 right-3 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSnapEnabled((s) => !s)}
          title="Snap dragged states to 32px grid tiles (hold Shift while dragging to bypass temporarily)"
          className={`px-2 py-1 rounded border text-xs font-medium cursor-pointer ${
            snapEnabled
              ? 'bg-[#fff7ed] border-[#ea580c] text-[#9a3412]'
              : 'bg-white border-[#c4ccd4] text-[#4b5563] hover:bg-[#f3f4f6]'
          }`}
        >
          Snap: {snapEnabled ? 'On' : 'Off'}
        </button>

        <div className="flex items-center bg-white border border-[#c4ccd4] rounded text-xs">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.35, +(z - 0.15).toFixed(2)))}
            title="Zoom Out"
            className="px-2 py-1 text-[#4b5563] hover:text-[#1f2328] hover:bg-[#f3f4f6] cursor-pointer"
          >
            −
          </button>
          <span className="px-2 py-1 font-mono text-[11px] text-[#4b5563] border-x border-[#c4ccd4] min-w-[48px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)))}
            title="Zoom In"
            className="px-2 py-1 text-[#4b5563] hover:text-[#1f2328] hover:bg-[#f3f4f6] cursor-pointer"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleFitView}
            title="Fit Graph to View"
            className="px-2.5 py-1 text-[#4b5563] hover:text-[#1f2328] hover:bg-[#f3f4f6] border-l border-[#c4ccd4] cursor-pointer"
          >
            Fit
          </button>
        </div>
      </div>
    </div>
  );
};
