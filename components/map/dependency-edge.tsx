"use client";

import { BaseEdge, getBezierPath } from "@xyflow/react";
import type { Edge, EdgeProps } from "@xyflow/react";

export type DependencyEdgeType = Edge<{ loopBottom: number; description: string }, "dependency">;

export function DependencyEdge(props: EdgeProps<DependencyEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } = props;
  const [bezier] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const bottom = (props.data?.loopBottom ?? Math.max(sourceY, targetY)) + 22;
  // Internal file imports go around their panel, rather than crossing its rows.
  const path = props.source === props.target
    ? `M ${sourceX} ${sourceY} C ${sourceX + 28} ${sourceY}, ${sourceX + 28} ${bottom}, ${(sourceX + targetX) / 2} ${bottom} C ${targetX - 28} ${bottom}, ${targetX - 28} ${targetY}, ${targetX} ${targetY}`
    : bezier;
  return <>
    <title>{props.data?.description}</title>
    <BaseEdge id={props.id} path={path} markerEnd={props.markerEnd} style={props.style} interactionWidth={0} />
  </>;
}
