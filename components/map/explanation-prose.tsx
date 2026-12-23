"use client";

import { Fragment, useMemo } from "react";
import type { ReactNode } from "react";

const clean = (text: string) => text.replace(/[`*#]/g, "");

export function ExplanationProse({ text, paths, reveal }: {
  text: string; paths: readonly string[]; reveal: (path: string) => void;
}) {
  const pathPattern = useMemo(() => paths.length ? new RegExp(
    [...new Set(paths)].filter((path) => path !== ".").sort((a, b) => b.length - a.length)
      .map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g",
  ) : null, [paths]);

  function linked(value: string): ReactNode {
    if (value === "." && paths.includes(".")) return <button type="button" className="explanation-path"
      aria-label="Repository root, select on map" onClick={() => reveal(".")}>.</button>;
    if (!pathPattern) return clean(value);
    const nodes: ReactNode[] = [];
    let end = 0;
    for (const match of value.matchAll(pathPattern)) {
      const start = match.index;
      // Do not turn a known path suffix into a link inside an unknown path.
      const after = value.slice(start + match[0].length);
      if ((start > 0 && /[\w/.-]/.test(value[start - 1])) || /^[\w/-]|^\.[\w]/.test(after)) continue;
      nodes.push(clean(value.slice(end, start)), <button key={start} type="button" className="explanation-path"
        aria-label={`${match[0]}, select on map`} onClick={() => reveal(match[0])}><bdi>{match[0]}</bdi></button>);
      end = start + match[0].length;
    }
    nodes.push(clean(value.slice(end)));
    return nodes;
  }

  function inline(value: string): ReactNode {
    const nodes: ReactNode[] = [];
    const pattern = /`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;
    let end = 0;
    for (const match of value.matchAll(pattern)) {
      nodes.push(<Fragment key={`plain-${match.index}`}>{linked(value.slice(end, match.index))}</Fragment>);
      nodes.push(match[1] !== undefined ? <code key={match.index}>{linked(match[1])}</code>
        : <strong key={match.index}>{inline(match[2])}</strong>);
      end = match.index + match[0].length;
    }
    nodes.push(<Fragment key="tail">{linked(value.slice(end))}</Fragment>);
    return nodes;
  }

  // Unexpected markdown is reduced to text, never rendered as raw HTML.
  const lines = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").split(/\r?\n/)
    .map((line) => line.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*```.*$/, "").replace(/^\s*\d+[.)]\s+/, ""));
  const blocks: { bullet: boolean; lines: string[] }[] = [];
  for (const line of lines) {
    if (!line.trim()) { blocks.push({ bullet: false, lines: [] }); continue; }
    const bullet = /^\s*[-*+]\s+/.test(line);
    const value = line.replace(/^\s*[-*+]\s+/, "");
    const previous = blocks.at(-1);
    if (previous?.lines.length && previous.bullet === bullet) previous.lines.push(value);
    else blocks.push({ bullet, lines: [value] });
  }
  return <div className="explanation-prose">{blocks.filter((block) => block.lines.length).map((block, index) =>
    block.bullet ? <ul key={index}>{block.lines.map((line, item) => <li key={item}>{inline(line)}</li>)}</ul>
      : <p key={index}>{inline(block.lines.join(" "))}</p>)}</div>;
}
