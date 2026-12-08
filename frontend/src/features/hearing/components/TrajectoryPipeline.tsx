import { useRef, useState } from 'react'
import type { PointerEvent, WheelEvent } from 'react'
import type { AgendaItem, HearingPipeline, MctsNode, PipelineStage } from '../types'
import { CheckIcon } from '../../../components/shared/icons'

interface TrajectoryPipelineProps {
  pipeline: HearingPipeline
  agenda: AgendaItem[]
}

/**
 * The "Begin Hearing" interpretability view: an animated stepper of the
 * trajectory-generation pipeline beside a live-growing search graph. Once
 * ready it collapses into a reopenable summary strip.
 */
export function TrajectoryPipeline({ pipeline, agenda }: TrajectoryPipelineProps) {
  const ready = pipeline.collapsed
  const [open, setOpen] = useState(false)

  if (ready && !open) {
    return <CollapsedStrip pipeline={pipeline} onExpand={() => setOpen(true)} />
  }

  return (
    <section className="rounded-lg border border-border bg-bg p-5">
      <header className="mb-4 flex items-center justify-between">
        <span className="font-display text-[11px] uppercase tracking-[0.14em] text-muted">
          {ready ? 'Hearing trajectory' : 'Generating hearing trajectory'}
        </span>
        {ready && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="font-display text-[10px] uppercase tracking-[0.14em] text-muted hover:text-ink"
          >
            collapse
          </button>
        )}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <PipelineStepper stages={pipeline.stages} />
        <MctsGraph nodes={pipeline.mctsNodes} agenda={agenda} />
      </div>
    </section>
  )
}

function CollapsedStrip({
  pipeline,
  onExpand,
}: {
  pipeline: HearingPipeline
  onExpand: () => void
}) {
  const lenses = pipeline.stages.find((s) => s.id === 'agendas')?.meta?.lensDone ?? 0
  const nodes = pipeline.mctsNodes.length
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-bg px-5 py-3">
      <div className="flex items-center gap-2 font-display text-[11px] uppercase tracking-[0.12em] text-muted">
        <CheckIcon size={12} className="inline-block" />
        Trajectory generated · {lenses} lenses · {nodes} search nodes
      </div>
      <button
        type="button"
        onClick={onExpand}
        className="font-display text-[10px] uppercase tracking-[0.14em] text-purple-700 hover:text-purple-600"
      >
        expand
      </button>
    </div>
  )
}

// ── Stepper ────────────────────────────────────────────────────────────────

function PipelineStepper({ stages }: { stages: PipelineStage[] }) {
  return (
    <ol className="flex flex-col gap-0.5">
      {stages.map((stage) => (
        <li
          key={stage.id}
          data-status={stage.status}
          className="
            group flex items-start gap-3 rounded-md px-3 py-2 transition-colors
            data-[status=active]:bg-purple-50/60
          "
        >
          <StatusGlyph status={stage.status} />
          <div className="min-w-0 flex-1">
            <div
              data-status={stage.status}
              className="
                text-[13.5px] text-muted transition-colors
                data-[status=active]:text-ink data-[status=done]:text-ink
                data-[status=error]:text-red-600
              "
            >
              {stage.label}
            </div>
            {stage.detail && (
              <div className="mt-0.5 truncate text-[12px] text-muted">{stage.detail}</div>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

function StatusGlyph({ status }: { status: PipelineStage['status'] }) {
  if (status === 'done') {
    return (
      <span className="mt-0.5 text-[13px] leading-none text-purple-600">
        <CheckIcon size={12} className="inline-block" />
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span className="mt-0.5 text-[13px] leading-none text-red-600">
        <ErrorGlyph />
      </span>
    )
  }
  if (status === 'active') {
    return (
      <span className="relative mt-1 flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple-500 opacity-60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-purple-500" />
      </span>
    )
  }
  return <span className="mt-1 h-2.5 w-2.5 rounded-full border border-ink/25" />
}

// ── Search graph canvas ───────────────────────────────────────────────────────

const GRAPH_WIDTH = 960
const GRAPH_HEIGHT = 560
const GRAPH_CENTER = { x: GRAPH_WIDTH / 2, y: GRAPH_HEIGHT / 2 }
const MIN_ZOOM = 0.45
const MAX_ZOOM = 2.4
const ZOOM_STEP = 0.18

function MctsGraph({ nodes, agenda }: { nodes: MctsNode[]; agenda: AgendaItem[] }) {
  const { positions, edges } = layoutGraph(nodes)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (nodes.length === 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: pan.x,
      originY: pan.y,
    }
    setDragging(true)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPan({
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    })
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
    setDragging(false)
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault()
    const direction = event.deltaY > 0 ? -1 : 1
    setZoom((current) => clamp(current + direction * ZOOM_STEP, MIN_ZOOM, MAX_ZOOM))
  }

  function zoomBy(delta: number) {
    setZoom((current) => clamp(current + delta, MIN_ZOOM, MAX_ZOOM))
  }

  function resetView() {
    setPan({ x: 0, y: 0 })
    setZoom(1)
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative overflow-hidden rounded-md border border-border bg-rail/40">
        {nodes.length === 0 ? (
          <div className="flex h-40 items-center justify-center font-display text-[11px] uppercase tracking-[0.14em] text-muted">
            Waiting for search...
          </div>
        ) : (
          <div
            className={
              dragging
                ? 'relative h-[320px] cursor-grabbing touch-none overflow-hidden select-none'
                : 'relative h-[320px] cursor-grab touch-none overflow-hidden select-none'
            }
            aria-label={`Draggable search graph canvas with ${nodes.length} nodes`}
            role="img"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onPointerLeave={handlePointerEnd}
            onWheel={handleWheel}
          >
            <svg
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              width={GRAPH_WIDTH}
              height={GRAPH_HEIGHT}
              className="absolute left-1/2 top-1/2 max-w-none"
              style={{
                transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${zoom})`,
              }}
            >
              <defs>
                <pattern id="mcts-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" className="stroke-ink/5" />
                </pattern>
                <radialGradient id="mcts-node" cx="35%" cy="30%" r="70%">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.58" />
                </radialGradient>
              </defs>
              <style>
                {
                  '@keyframes mctsPop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}'
                }
              </style>
              <rect width={GRAPH_WIDTH} height={GRAPH_HEIGHT} fill="url(#mcts-grid)" />
              {edges.map((edge) => (
                <line
                  key={`e-${edge.child.id}`}
                  x1={edge.parent.x}
                  y1={edge.parent.y}
                  x2={edge.child.x}
                  y2={edge.child.y}
                  className="stroke-ink/15"
                  strokeWidth={Math.max(0.8, 2.2 - edge.child.depth * 0.25)}
                />
              ))}
              {nodes.map((node) => {
                const pos = positions.get(node.id)
                if (!pos) return null
                const root = node.parent < 0
                const title = node.title || (root ? 'Case' : `Search node ${node.id}`)
                return (
                  <g
                    key={`n-${node.id}`}
                    transform={`translate(${pos.x} ${pos.y})`}
                    className="cursor-pointer"
                    aria-label={title}
                    style={{ animation: 'mctsPop .28s ease-out' }}
                  >
                    <title>{title}</title>
                    <circle
                      r={root ? 9 : Math.max(4, 8 - node.depth * 0.8)}
                      className={
                        root ? 'fill-purple-700 text-purple-700' : 'fill-purple-400 text-purple-500'
                      }
                    />
                    <circle r={root ? 14 : 10} className="fill-transparent stroke-ink/10" />
                  </g>
                )
              })}
            </svg>
          </div>
        )}
        {nodes.length > 0 && (
          <>
            <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-bg/90 px-2 py-1 font-display text-[10px] uppercase tracking-[0.12em] text-muted shadow-sm">
              drag · wheel zoom · {nodes.length} nodes
            </div>
            <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded bg-bg/90 p-1 shadow-sm">
              <button
                type="button"
                title="Zoom out"
                onClick={() => zoomBy(-ZOOM_STEP)}
                className="flex h-7 w-7 items-center justify-center rounded border border-border text-sm text-ink hover:bg-rail"
              >
                -
              </button>
              <button
                type="button"
                title="Reset graph view"
                onClick={resetView}
                className="h-7 min-w-12 rounded border border-border px-2 font-display text-[10px] text-muted hover:bg-rail"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                title="Zoom in"
                onClick={() => zoomBy(ZOOM_STEP)}
                className="flex h-7 w-7 items-center justify-center rounded border border-border text-sm text-ink hover:bg-rail"
              >
                +
              </button>
            </div>
          </>
        )}
      </div>

      {agenda.length > 0 && (
        <ol className="flex flex-col gap-1">
          {agenda.map((item, i) => (
            <li key={item.id} className="flex items-baseline gap-2 text-[12.5px] text-text">
              <span className="font-display text-[11px] text-purple-700">{i + 1}.</span>
              <span className="truncate">{item.label}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function layoutGraph(nodes: MctsNode[]): {
  positions: Map<number, { x: number; y: number }>
  edges: {
    parent: { x: number; y: number }
    child: { id: number; x: number; y: number; depth: number }
  }[]
} {
  const positions = new Map<number, { x: number; y: number }>()
  const childrenByParent = new Map<number, MctsNode[]>()

  for (const node of nodes) {
    if (node.parent < 0) continue
    childrenByParent.set(node.parent, [...(childrenByParent.get(node.parent) ?? []), node])
  }

  for (const children of childrenByParent.values()) {
    children.sort((a, b) => a.id - b.id)
  }

  const sorted = [...nodes].sort((a, b) => a.depth - b.depth || a.id - b.id)
  for (const node of sorted) {
    if (node.parent < 0 || node.depth === 0) {
      positions.set(node.id, GRAPH_CENTER)
      continue
    }

    const parent = positions.get(node.parent) ?? GRAPH_CENTER
    const siblings = childrenByParent.get(node.parent) ?? [node]
    const siblingIndex = Math.max(
      0,
      siblings.findIndex((child) => child.id === node.id),
    )
    const siblingCount = Math.max(1, siblings.length)
    const parentRoot =
      node.parent === 0 || nodes.find((candidate) => candidate.id === node.parent)?.parent === -1
    const angle = parentRoot
      ? (siblingIndex / siblingCount) * Math.PI * 2 - Math.PI / 2
      : seededAngle(node.id, node.parent, node.depth)
    const radius = parentRoot
      ? 150 + siblingCount * 3
      : 96 + node.depth * 42 + (siblingIndex % 3) * 18
    const x = clamp(parent.x + Math.cos(angle) * radius, 36, GRAPH_WIDTH - 36)
    const y = clamp(parent.y + Math.sin(angle) * radius, 36, GRAPH_HEIGHT - 36)
    positions.set(node.id, { x, y })
  }

  const edges = nodes.flatMap((node) => {
    const child = positions.get(node.id)
    const parent = positions.get(node.parent)
    if (!child || !parent || node.parent < 0) return []
    return [{ parent, child: { id: node.id, ...child, depth: node.depth } }]
  })

  return { positions, edges }
}

function seededAngle(id: number, parent: number, depth: number): number {
  const degrees = (id * 137.508 + parent * 29 + depth * 47) % 360
  return (degrees / 180) * Math.PI
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function ErrorGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true" className="inline-block">
      <path
        d="M3 3l6 6M9 3l-6 6"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  )
}
