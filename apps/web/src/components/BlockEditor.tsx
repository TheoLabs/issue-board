import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
// 묶음 전체(@milkdown/crepe)에는 쓰지 않는 수식·다이어그램·코드 편집기가 딸려 온다. 필요한 것만 담는다.
import { CrepeBuilder } from '@milkdown/crepe/builder';
import { blockEdit } from '@milkdown/crepe/feature/block-edit';
import { cursor } from '@milkdown/crepe/feature/cursor';
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip';
import { listItem } from '@milkdown/crepe/feature/list-item';
import { placeholder } from '@milkdown/crepe/feature/placeholder';
import { table } from '@milkdown/crepe/feature/table';
import { toolbar } from '@milkdown/crepe/feature/toolbar';
import { topBar } from '@milkdown/crepe/feature/top-bar';
import { editorViewCtx } from '@milkdown/kit/core';
import type { Node as DocNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, Selection, type EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/reset.css';
import '@milkdown/crepe/theme/common/block-edit.css';
import '@milkdown/crepe/theme/common/cursor.css';
import '@milkdown/crepe/theme/common/link-tooltip.css';
import '@milkdown/crepe/theme/common/list-item.css';
import '@milkdown/crepe/theme/common/placeholder.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import '@milkdown/crepe/theme/common/table.css';
import '@milkdown/crepe/theme/common/top-bar.css';
import { calloutVariant, priorityChip } from './Markdown';
import { SHIMMER_MS, shimmerDelay } from '../shimmer';

const LOCALE = {
  'common.confirm': '확인',
  'placeholder.text': "내용을 쓰거나 '/'를 눌러 표·체크리스트를 넣으세요",
  'format.bold': '굵게',
  'format.italic': '기울임',
  'format.strikethrough': '취소선',
  'format.inlineCode': '코드',
  'format.link': '링크',
  'format.footnote': '각주',
  'block.paragraph': '본문',
  'block.heading1': '제목 1',
  'block.heading2': '제목 2',
  'block.heading3': '제목 3',
  'block.heading4': '제목 4',
  'block.heading5': '제목 5',
  'block.heading6': '제목 6',
  'block.quote': '강조 박스',
  'block.divider': '구분선',
  'block.bulletList': '글머리 목록',
  'block.orderedList': '번호 목록',
  'block.taskList': '체크리스트',
  'block.table': '표',
  'block.codeBlock': '코드 블록',
  'slashMenu.textGroup': '글',
  'slashMenu.listGroup': '목록',
  'slashMenu.advancedGroup': '표·코드',
  'slashMenu.text': '본문',
  'slashMenu.bulletList': '글머리 목록',
  'slashMenu.orderedList': '번호 목록',
  'slashMenu.taskList': '체크리스트',
  'slashMenu.codeBlock': '코드 블록',
  'blockHandle.add': '블록 추가',
  'link.placeholder': '링크 붙여넣기',
  'link.copy': '링크 복사',
  'link.edit': '링크 수정',
  'link.remove': '링크 제거',
  'table.addRow': '행 추가',
  'table.addColumn': '열 추가',
  'table.deleteRow': '행 삭제',
  'table.deleteColumn': '열 삭제',
  'table.alignLeft': '왼쪽 정렬',
  'table.alignCenter': '가운데 정렬',
  'table.alignRight': '오른쪽 정렬',
} as const;

/** 읽기 화면(Markdown)과 같은 모양을 편집기에도 입힌다: 콜아웃 색, 우선순위 칩, 목차 id. */
function lookDecorations(state: EditorState, hideTopTitle: boolean): DecorationSet {
  const { doc, selection } = state;
  const out: Decoration[] = [];
  let h2 = 0;
  doc.descendants((node, pos, parent) => {
    const end = pos + node.nodeSize;
    if (node.type.name === 'heading') {
      // 맨 위 H1은 위에 있는 문서 제목과 겹치므로 숨긴다. 커서가 그 안에 있으면 쓰는 글이
      // 사라져 보이지 않게 드러낸다.
      if (hideTopTitle && pos === 0 && node.attrs.level === 1 && selection.from >= end) {
        out.push(Decoration.node(pos, end, { class: 'doc-duplicate-title' }));
      }
      if (node.attrs.level === 2) {
        out.push(Decoration.node(pos, end, { id: `sec-${h2++}` }));
      }
    } else if (node.type.name === 'blockquote') {
      out.push(
        Decoration.node(pos, end, {
          class: `callout callout-${calloutVariant(node.textContent)}`,
        }),
      );
    } else if (parent?.type.name === 'table_cell' && node.isTextblock) {
      const chip = priorityChip(node.textContent);
      if (chip) {
        out.push(Decoration.inline(pos + 1, end - 1, { class: `chip ${chip.cls}` }));
      }
    }
  });
  return DecorationSet.create(doc, out);
}

/** 문단·제목·칸 단위의 내용. 체크 여부도 포함해 비교한다. */
function textblocks(doc: DocNode): { key: string; from: number; to: number }[] {
  const out: { key: string; from: number; to: number }[] = [];
  doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) return;
    out.push({
      key: `${node.textContent}|${String(parent?.attrs.checked ?? '')}`,
      from: pos,
      to: pos + node.nodeSize,
    });
  });
  return out;
}

const lookKey = new PluginKey<DecorationSet>('ib-look');
const shimmerKey = new PluginKey<DecorationSet>('ib-shimmer');

const lookPlugin = (hideTopTitle: boolean) =>
  $prose(
    () =>
      new Plugin<DecorationSet>({
        key: lookKey,
        state: {
          init: (_, state) => lookDecorations(state, hideTopTitle),
          apply: (tr, set, _, state) =>
            tr.docChanged || tr.selectionSet ? lookDecorations(state, hideTopTitle) : set,
        },
        props: { decorations: (s) => lookKey.getState(s) },
      }),
  );

const shimmerPlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: shimmerKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) =>
          (tr.getMeta(shimmerKey) as DecorationSet | undefined) ??
          set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (s) => shimmerKey.getState(s) },
    }),
);

function shimmer(view: EditorView, before: Set<string>): void {
  const fresh = textblocks(view.state.doc).filter((b) => !before.has(b.key));
  if (!fresh.length) return;
  const set = DecorationSet.create(
    view.state.doc,
    fresh.map((b, i) =>
      Decoration.node(b.from, b.to, {
        'data-shimmer': '',
        style: `--shimmer-delay:${shimmerDelay(i)}ms`,
      }),
    ),
  );
  view.dispatch(view.state.tr.setMeta(shimmerKey, set));
  window.setTimeout(() => {
    if (!view.isDestroyed) {
      view.dispatch(view.state.tr.setMeta(shimmerKey, DecorationSet.empty));
    }
  }, shimmerDelay(fresh.length) + SHIMMER_MS);
}

/**
 * 노션식 편집기(Milkdown Crepe). 보이는 그대로 고치고 `/`나 도구 막대로 표·체크리스트를 넣는다.
 * 저장 형식은 마크다운이며, 손대지 않은 블록은 원문 글자를 그대로 유지한다(preserveSource).
 */
export default function BlockEditor({
  value,
  label,
  hideTopTitle,
  flushRef,
  onChange,
}: {
  value: string;
  label: string;
  /** 맨 위 H1을 숨긴다 (문서 제목이 따로 보이는 화면) */
  hideTopTitle: boolean;
  /** 변경 알림은 조금 늦게 온다. 저장 직전에 불러 마지막 글자까지 넘겨받는다. */
  flushRef: RefObject<(() => void) | null>;
  onChange: (markdown: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const crepeRef = useRef<CrepeBuilder | null>(null);
  /** 편집기와 바깥이 마지막으로 맞춘 내용 */
  const synced = useRef(value);
  const latestValue = useRef(value);
  latestValue.current = value;
  const change = useRef(onChange);
  change.current = onChange;

  useLayoutEffect(() => {
    let ready = false;
    let disposed = false;
    synced.current = latestValue.current;
    const crepe = new CrepeBuilder({
      root: rootRef.current,
      defaultValue: synced.current,
      preserveSource: true,
      ariaLabel: label,
      locale: LOCALE,
      exclude: ['Image', 'Footnote'],
    });
    crepe
      .addFeature(cursor)
      .addFeature(listItem)
      .addFeature(linkTooltip)
      .addFeature(blockEdit)
      .addFeature(placeholder)
      .addFeature(toolbar)
      .addFeature(table)
      .addFeature(topBar);
    crepe.editor.use(lookPlugin(hideTopTitle)).use(shimmerPlugin);
    const emit = () => {
      const md = crepe.getMarkdown();
      if (md === synced.current) return;
      synced.current = md;
      change.current(md);
    };
    crepe.on((api) => api.markdownUpdated(() => ready && !disposed && emit()));
    const created = crepe.create().then(() => {
      if (disposed) return;
      // 첫 커서는 숨긴 H1 안에 놓인다. 그 뒤로 옮겨야 숨김이 유지된다.
      crepe.editor.action((ctx) => {
        const { state, dispatch } = ctx.get(editorViewCtx);
        const first = state.doc.firstChild;
        if (!hideTopTitle || first?.type.name !== 'heading' || first.attrs.level !== 1) return;
        dispatch(
          state.tr.setSelection(Selection.near(state.doc.resolve(first.nodeSize))),
        );
      });
      ready = true;
      flushRef.current = emit;
      crepeRef.current = crepe;
      // 만드는 사이 바깥 내용이 바뀌었을 수 있다.
      if (latestValue.current !== synced.current) {
        synced.current = latestValue.current;
        crepe.setMarkdown(latestValue.current, { addToHistory: false });
      }
    });
    return () => {
      // 변경 알림은 조금 늦게 온다. 떠나기 전에 마지막 글자까지 넘긴다.
      if (ready) emit();
      disposed = true;
      crepeRef.current = null;
      flushRef.current = null;
      void created.then(() => crepe.destroy());
    };
  }, [label, hideTopTitle, flushRef]);

  // 밖(Claude·다른 탭)에서 바뀐 내용을 반영하고 바뀐 곳을 반짝인다.
  useEffect(() => {
    const crepe = crepeRef.current;
    if (!crepe || value === synced.current) return;
    crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const before = new Set(textblocks(view.state.doc).map((b) => b.key));
      synced.current = value;
      crepe.setMarkdown(value, { addToHistory: false, deferWhileComposing: true });
      shimmer(view, before);
    });
  }, [value]);

  return <div className="block-editor markdown" ref={rootRef} />;
}
