import type { Problem } from "@tft-master/core";
import type { FormatCheck, ParsedAdvice } from "./types.ts";

export function parseAdvice(text: string): ParsedAdvice {
  const sections = text.replace(/\*\*(【(?:指令|理由|展开|换路线)】)\*\*/g, "$1");
  const directive = /【指令】([^\n]*)/.exec(sections)?.[1]?.trim()
    || /【指令】[^\S\n]*\n\s*(?!【)([^\n【]+)/.exec(sections)?.[1]?.trim()
    || null;
  const reasons = /【理由】([\s\S]*?)(?:【展开】|【换路线】|$)/.exec(sections)?.[1] ?? "";
  return {
    directive,
    // eslint-disable-next-line no-control-regex -- Match Python splitlines() in the eval.
    reasons: reasons.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/).map((line) => line.trim()).filter(Boolean),
    expand: /【展开】([\s\S]*?)(?:【换路线】|$)/.exec(sections)?.[1]?.trim() || null,
    changeTo: /【换路线】[^\d\n]*(\d+)/.exec(sections)?.[1] ?? null,
  };
}

export function checkFormat(text: string): FormatCheck {
  const parsed = parseAdvice(text);
  const hasDirective = text.includes("【指令】");
  const directiveLength = hasDirective ? [...(parsed.directive ?? "")].length : null;
  const reasons = parsed.reasons.length;
  return {
    hasDirective,
    directiveLength,
    reasons,
    chars: [...text].length,
    citations: [...text.matchAll(/\[(攻略#\p{Nd}+|DB-[^\]]+|对局记录|假设)/gu)].length,
    ok: directiveLength !== null && directiveLength > 0 && directiveLength <= 30 && reasons >= 1 && reasons <= 3,
  };
}

export function rewriteRequest(problems: Problem[]): string {
  return `你的建议有不可执行的地方：${problems.map((problem) => problem.message).join("；")}。请按同样的格式重写。`;
}
