import { useState } from 'react';

/** 問題一覧の検索条件と取り込み欄。別ページへ移っても残すため、StudyWorkspace が保持する。 */
export function useProblemListState() {
  const [query, setQuery] = useState('');
  const [onlySaved, setOnlySaved] = useState(false);
  const [pageNum, setPageNum] = useState(0);
  const [importText, setImportText] = useState('');
  const [importNotice, setImportNotice] = useState('');
  return {
    query,
    setQuery,
    onlySaved,
    setOnlySaved,
    pageNum,
    setPageNum,
    importText,
    setImportText,
    importNotice,
    setImportNotice,
  };
}

export type ProblemListState = ReturnType<typeof useProblemListState>;
