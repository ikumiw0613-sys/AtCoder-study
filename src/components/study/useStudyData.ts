import { useEffect, useRef, useState } from 'react';
import type { StudyData } from '../../domain/study';
import { legacyAcFor, loadStudy, saveStudy } from '../../services/studyStorage';

/**
 * 利用者ごとの学習記録の読み込みと保存。
 * owner は初回だけ読むため、利用者の切り替え時は呼び出し側の key で作り直す。
 */
export function useStudyData(owner: string | null) {
  const [initial] = useState(() => loadStudy(owner));
  const [data, setData] = useState(initial.data);
  const dataRef = useRef(data);
  dataRef.current = data;
  const [warning, setWarning] = useState(initial.warning);
  const [legacyAc] = useState(() =>
    initial.data.legacySync
      ? new Set(initial.data.legacySync.accepted.map((x) => x.problemId))
      : legacyAcFor(owner),
  );
  useEffect(() => {
    if (initial.migrated && initial.writable && !saveStudy(owner, initial.data))
      setWarning('旧記録は保持されています。新形式への保存に失敗しました。');
  }, [initial, owner]);
  function change(next: StudyData) {
    dataRef.current = next;
    setData(next);
    if (!initial.writable || !saveStudy(owner, next))
      setWarning(
        '保存できませんでした。記録はこの画面のメモリ上のみです。旧データは維持されます。',
      );
    else setWarning(null);
  }
  return { data, dataRef, warning, change, legacyAc };
}
