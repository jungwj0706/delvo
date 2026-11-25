import { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { colorApi } from '../../api';
import type { Notify } from '../../model';
import { Badge, Button, Modal } from '../../ui';
import { ColorField } from './ColorField';
import { formatRatio } from './model';
import type { Candidate, ColorChange, Contrast } from './model';

type Pair = { fg: string; bg: string };
const criteria = [
  { label: '일반 텍스트', minimum: 4.5 }, { label: '큰 텍스트', minimum: 3 }, { label: 'UI 구성 요소', minimum: 3 },
];

export function ContrastView({ initial, primary, save, notify }: {
  initial: Pair; primary?: string; save: (change: ColorChange, onSuccess?: () => void) => Promise<void>; notify: Notify;
}) {
  const [pair, setPair] = useState(initial);
  const [result, setResult] = useState<{ key: string; value?: Contrast; error?: string }>();
  const [review, setReview] = useState<Candidate>();
  const { fg, bg } = pair;
  const key = JSON.stringify(pair);
  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      colorApi.contrast(fg, bg).then(value => {
        if (active) setResult({ key, value });
      }).catch((error: unknown) => { if (active) setResult({ key, error: String(error) }); });
    }, 110);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [fg, bg, key]);
  const value = result?.key === key ? result.value : undefined;
  const failure = result?.key === key ? result.error : undefined;
  const displayed = value ?? result?.value;
  const ratio = value?.ratio;
  const foreground = displayed?.foreground.hex ?? '#5278FF';
  const background = displayed?.background.hex ?? '#FFFFFF';
  const appliesToPrimary = primary === value?.foreground.hex;
  return <>
    <div className="contrast-grid">
      <section className="panel contrast-box">
        <div className="section-line"><h2>비교할 색상</h2>
          <Button onClick={() => setPair({ fg: bg, bg: fg })}><ArrowLeftRight size={14} /> 색상 바꾸기</Button>
        </div>
        <div className="mt-4 grid gap-5">
          <ColorField label="전경색" value={fg} onChange={fg => setPair(current => ({ ...current, fg }))} />
          <ColorField label="배경색" value={bg} onChange={bg => setPair(current => ({ ...current, bg }))} />
        </div>
        {failure && <p className="text-danger mt-3" role="alert">{failure}</p>}
      </section>
      <section className="panel contrast-box ratio-panel">
        <h2 className="muted">대비 비율</h2>
        <div aria-live="polite"><strong>{ratio === undefined ? '—' : formatRatio(ratio)}</strong>
          {ratio !== undefined && <Badge tone={ratio >= 4.5 ? 'success' : 'danger'}>
            {ratio >= 4.5 ? '비교 항목 모두 통과' : '일반 텍스트 기준 미달'}
          </Badge>}
        </div>
      </section>
      <section className="panel contrast-box criteria-panel">
        <h2>WCAG 2.2 · AA</h2>
        <ul>{criteria.map(({ label, minimum }) => <li key={label}><span>{label}</span><span className="muted">{minimum} : 1</span>
          {ratio !== undefined ? <Badge tone={ratio >= minimum ? 'success' : 'danger'}>{ratio >= minimum ? '통과' : '미달'}</Badge> : <span className="muted">—</span>}</li>)}</ul>
      </section>
    </div>
    <section className="panel contrast-preview" style={{ color: foreground, background }}>
      <div><h2>내 자산을 더 명확하게</h2><p className="mt-2">일반 텍스트의 가독성을 확인해 보세요.</p></div>
      <span className="preview-button button" style={{ background: foreground, color: background }}>샘플 버튼</span>
    </section>
    <section className="mt-8">
      <h2>개선 후보</h2><p className="muted my-3">OKLCH 밝기를 탐색해 기준을 만족하면서 원본과 가까운 전경색을 찾습니다.</p>
      {!!value?.candidates.length ? <div className="candidate-grid">{value.candidates.map((candidate, index) =>
        <article className="panel candidate" key={candidate.hex}>
          <div className="flex items-center gap-3"><div className="swatch-chip" style={{ background: candidate.hex }} />
            <div><code>{candidate.hex}</code><p className="muted mt-1">{formatRatio(candidate.ratio)} · ΔE {candidate.delta.toFixed(3)}</p></div></div>
          <div className="section-line mt-5"><Badge>{index === 0 ? '추천' : candidate.target >= 7 ? '높은 대비' : '추가 대비'}</Badge>
            <Button variant={index === 0 ? 'primary' : 'default'} onClick={() => setReview(candidate)}>후보 미리보기</Button></div>
        </article>)}</div> : <p className="panel p-4 muted">{value ? value.ratio >= 4.5 ? '현재 색상 조합으로 기준을 충족합니다.' :
        '이 배경에서 기준을 충족하는 전경색을 찾을 수 없습니다.' : '유효한 색상 두 개를 입력하면 후보를 확인할 수 있습니다.'}</p>}
      <p className="muted mt-4 text-xs">색상으로 상태를 표시할 때 텍스트나 아이콘도 함께 사용하세요.</p>
    </section>
    {review && value && <Modal title="개선 후보 미리보기"
      description={appliesToPrimary ? '기본 / 500 토큰과 연동된 자동 테마를 변경하기 전에 비교하세요.' : '비교 중인 전경색의 가독성이 어떻게 달라지는지 확인하세요.'}
      width={650} onClose={() => setReview(undefined)} footer={<>
        <Button onClick={() => setReview(undefined)}>취소</Button>
        <Button variant="primary" onClick={() => {
          const apply = () => { setPair({ fg: review.hex, bg: background }); setReview(undefined); };
          if (appliesToPrimary) void save({ kind: 'generate', id: 'primary', input: review.hex }, apply);
          else { apply(); notify(`비교 전경색을 ${review.hex}로 변경했습니다.`); }
        }}>후보 적용</Button>
      </>}>
      <div className="grid grid-cols-2 gap-4">
        {[{ label: '변경 전', hex: foreground, ratio: value.ratio }, { label: '변경 후', hex: review.hex, ratio: review.ratio }].map(item =>
          <div className="panel candidate-review" key={item.label} style={{ background }}>
            <p className="review-caption">{item.label}</p><h3 style={{ color: item.hex }}>더 명확한 자산 관리</h3>
            <code className="review-caption">{item.hex} · {background} 배경</code>
            <p><Badge tone={item.ratio >= 4.5 ? 'success' : 'danger'}>{formatRatio(item.ratio)} · {item.ratio >= 4.5 ? '통과' : '미달'}</Badge></p>
          </div>)}
      </div>
      <p className="muted mt-5">색상 차이 ΔE OKLab {review.delta.toFixed(3)}</p>
    </Modal>}
  </>;
}
