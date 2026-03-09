'use client';

import {
  EditorView,
  keymap,
  placeholder,
} from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

export interface MarkdownSectionEditorRef {
  getSelection(): {
    text: string;
    from: number;
    to: number;
    rect: DOMRect;
  } | null;
  replaceSelection(newText: string): void;
}

interface MarkdownSectionEditorProps {
  sectionKey: string;
  value: string;
  readOnly: boolean;
  onChange: (key: string, value: string) => void;
  isHighlighted: boolean;
  onSectionFocus?: (sectionKey: string) => void;
}

export const MarkdownSectionEditor = forwardRef<MarkdownSectionEditorRef, MarkdownSectionEditorProps>(
  function MarkdownSectionEditor(
    { sectionKey, value, readOnly, onChange, isHighlighted, onSectionFocus },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const [highlightClass, setHighlightClass] = useState(false);
    const lastValueRef = useRef(value);
    const onSectionFocusRef = useRef(onSectionFocus);
    const onChangeRef = useRef(onChange);
    const readOnlyRef = useRef(readOnly);
    const isSyncingRef = useRef(false);

    onSectionFocusRef.current = onSectionFocus;
    onChangeRef.current = onChange;
    readOnlyRef.current = readOnly;

    useEffect(() => {
      if (!containerRef.current) return;

      const state = EditorState.create({
        doc: value,
        extensions: [
          markdown(),
          oneDark,
          EditorView.editable.of(!readOnly),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !isSyncingRef.current) {
              const newValue = update.state.doc.toString();
              onChangeRef.current(sectionKey, newValue);
            }
          }),
          keymap.of([...defaultKeymap, indentWithTab]),
          placeholder('Write here…'),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });

      viewRef.current = view;
      lastValueRef.current = value;

      const focusHandler = () => {
        onSectionFocusRef.current?.(sectionKey);
      };
      view.contentDOM.addEventListener('focus', focusHandler);

      return () => {
        view.contentDOM.removeEventListener('focus', focusHandler);
        view.destroy();
        viewRef.current = null;
      };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sectionKey]);

    function getSelectionFromView(view: EditorView): { text: string; from: number; to: number; rect: DOMRect } | null {
      const main = view.state.selection.main;
      if (main.from === main.to) return null;
      const text = view.state.sliceDoc(main.from, main.to);
      const rect = view.coordsAtPos(main.from);
      return { text, from: main.from, to: main.to, rect };
    }

    useImperativeHandle(
      ref,
      () => ({
        getSelection() {
          const view = viewRef.current;
          if (!view) return null;
          return getSelectionFromView(view);
        },
        replaceSelection(newText: string) {
          const view = viewRef.current;
          if (!view || readOnlyRef.current) return;
          view.dispatch(view.state.replaceSelection(newText));
        },
      }),
      [],
    );

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const currentDoc = view.state.doc.toString();
      if (value !== currentDoc) {
        isSyncingRef.current = true;
        try {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: value },
          });
        } finally {
          isSyncingRef.current = false;
        }
      }
      lastValueRef.current = value;
    }, [value]);

    useEffect(() => {
      if (isHighlighted) {
        setHighlightClass(true);
        const t = setTimeout(() => setHighlightClass(false), 3000);
        return () => clearTimeout(t);
      }
    }, [isHighlighted]);

    return (
      <div
        ref={containerRef}
        className={`rounded-lg overflow-hidden border bg-[#252525] p-3 text-sm text-white transition-colors ${
          highlightClass ? 'border-blue-500/60' : 'border-white/10 focus-within:border-white/30'
        }`}
      />
    );
  },
);
