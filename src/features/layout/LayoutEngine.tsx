import { useEffect, useRef, useState } from 'react';
import { Download, Laptop, Monitor, Smartphone, WandSparkles } from 'lucide-react';
import { layoutApi } from '../../api';
import type { ProjectActions } from '../../model';
import { Badge, Button, Field, PageHead } from '../../ui';
import { CodeExport } from '../CodeExport';
import type { CodeFile } from '../color/model';
import type { LayoutEvaluation, LayoutRule, LayoutRules, LayoutSample } from './model';

const devices = [
  { id: 0, label: '모바일', icon: Smartphone },
  { id: 1, label: '태블릿', icon: Laptop },
  { id: 2, label: '데스크톱', icon: Monitor },
] as const;
const fields = [
  ['width', '브레이크포인트 (px)', 240, 4096], ['container', '컨테이너 최대 너비 (px)', 96, 4096],
  ['padding', '바깥 여백 (px)', 0, 256], ['inner', '카드 안쪽 여백 (px)', 0, 96],
  ['gap', '카드 간격 (px)', 0, 128], ['columns', '그리드 열 수', 1, 8],
  ['minimumCard', '카드 최소 너비 (px)', 64, 1200], ['font', '본문 글자 크기 (px)', 9, 56],
] as const;

export function LayoutEngine({ project, run, update, notify }: ProjectActions) {
  const [rules, setRules] = useState(project.layout);
  const [device, setDevice] = useState<0 | 1 | 2>(0);
  const [width, setWidth] = useState(project.layout.stops[0].width);
  const [read, setRead] = useState<{ rules: LayoutRules; width: number; value?: LayoutEvaluation; error?: string }>();
  const [exporting, setExporting] = useState<CodeFile>();
  const [showComparison, setShowComparison] = useState(false);
  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      layoutApi.evaluate(rules, width).then(value => {
        if (active) setRead({ rules, width, value });
      }).catch((error: unknown) => { if (active) setRead({ rules, width, error: String(error) }); });
    }, 90);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [rules, width]);
  const reading = read?.rules === rules && read.width === width ? read : undefined;
  const value = reading?.value;
  const changed = JSON.stringify(rules) !== JSON.stringify(project.layout);
  const modify = (patch: Partial<LayoutRule>) => setRules(current => ({
    ...current, stops: current.stops.map((rule, index) => index === device ? { ...rule, ...patch } : rule) as LayoutRules['stops'],
  }));
  const save = (next: LayoutRules) => run(async () => {
    const saved = await layoutApi.save(project.id, next);
    update(saved); setRules(saved.layout);
    setShowComparison(false);
    notify(saved.activities[0].message);
  }, true);
  return <div className="page">
    <PageHead title="레이아웃 엔진" description="화면 너비에 따라 여백, 글자 크기와 카드 배치 규칙을 조정하세요."
      actions={<>
        <Button disabled={!value} onClick={() => void run(async () => setExporting(await layoutApi.export(rules)))}><Download size={14} /> CSS 내보내기</Button>
        <Button variant="primary" disabled={!changed || !value} onClick={() => void save(rules)}>규칙 저장</Button>
      </>} />
    <div className="responsive-workbench">
      <section className="panel responsive-panel">
        <h2>브레이크포인트 규칙</h2>
        <div className="actions mt-4 mb-5">{devices.map(({ id, label, icon: Icon }) =>
          <Button key={id} variant={id === device ? 'primary' : 'default'} aria-pressed={id === device}
            onClick={() => { setDevice(id); setWidth(rules.stops[id].width); }}><Icon size={14} /> {label}</Button>)}</div>
        <div className="responsive-fields">
          {fields.map(([name, label, minimum, maximum]) => <Field label={label} key={name}>
            <input type="number" min={minimum} max={maximum} step={1} value={rules.stops[device][name]}
              onChange={event => modify({ [name]: Number(event.target.value) })} />
          </Field>)}
          <Field label="가로 정렬"><select value={rules.stops[device].align} onChange={event => modify({ align: event.target.value as LayoutRule['align'] })}>
            <option value="center">가운데</option><option value="start">왼쪽</option>
          </select></Field>
          <label className="flex items-center gap-2 self-end mb-2"><input type="checkbox" checked={rules.stops[device].visible}
            onChange={event => modify({ visible: event.target.checked })} /> 카드 부가 정보 표시</label>
        </div>
        {reading?.error && <p role="alert" className="flow-warning mt-4">{reading.error}</p>}
        <div className="responsive-mode"><span>배치 모드</span><Badge tone={rules.optimized ? 'success' : 'neutral'}>{rules.optimized ? '제약 기반' : '수동'}</Badge>
          {rules.optimized && <Button onClick={() => setRules({ ...rules, optimized: false })}>수동 규칙 보기</Button>}</div>
      </section>
      <section className="panel responsive-panel min-w-0">
        <div className="section-line"><h2>반응형 미리보기</h2>
          <Button disabled={!value} variant={showComparison ? 'primary' : 'default'} aria-pressed={showComparison}
            onClick={() => setShowComparison(value => !value)}><WandSparkles size={14} /> 최적화 비교</Button>
        </div>
        <div className="responsive-width"><label htmlFor="preview-width">뷰포트</label>
          <input type="range" aria-label="미리보기 너비 조절" min={240} max={4096} value={width} onChange={event => setWidth(Number(event.target.value))} />
          <input id="preview-width" type="number" min={240} max={4096} value={width} onChange={event => setWidth(Number(event.target.value))} /><span>px</span>
        </div>
        {value && <div className={`responsive-previews ${showComparison ? 'responsive-compare' : ''}`}>
          <div><div className="section-line mb-2"><b>현재 규칙</b><ViolationBadge sample={value.current} /></div><Preview project={project.name} sample={value.current} /></div>
          {showComparison && <div><div className="section-line mb-2"><b>최적화 후보</b><ViolationBadge sample={value.proposed} /></div>
            <Preview project={project.name} sample={value.proposed} /></div>}
        </div>}
        {!value && <p className="muted p-4" role="status">{reading?.error ? '입력 규칙을 수정하면 미리보기를 계산합니다.' : '미리보기를 계산하는 중…'}</p>}
        {showComparison && value && <div className="actions justify-end mt-4">
          <Button variant="primary" disabled={rules.optimized} onClick={() => void save({ ...rules, optimized: true })}>최적화 후보 적용</Button>
        </div>}
      </section>
    </div>
    {value && <section className="panel responsive-panel mt-5">
      <div className="section-line mb-3"><h2>브레이크포인트별 평가</h2><span className="muted">선형 보간 · 제약 기반 후보</span></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>기기</th><th>너비</th><th>열 수</th><th>넘침</th><th>겹침</th><th>제약 위반</th></tr></thead>
        <tbody>{value.comparisons.map(({ before, after }, index) => <tr key={index}>
          <th scope="row">{devices[index].label}</th><td>{before.viewport}px</td>
          <td>{before.columns} → {after.columns}</td><td>{before.overflow ? '있음' : '없음'} → {after.overflow ? '있음' : '없음'}</td>
          <td>{before.overlaps} → {after.overlaps}</td><td><Badge tone={before.violations > after.violations ? 'success' : 'neutral'}>{before.violations} → {after.violations}</Badge></td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {exporting && <CodeExport title="반응형 CSS 내보내기" description="브레이크포인트, clamp()와 그리드 규칙을 복사하거나 저장하세요."
      file={exporting} run={run} onClose={() => setExporting(undefined)} summary="3개 브레이크포인트 · UTF-8" />}
  </div>;
}

function ViolationBadge({ sample }: { sample: LayoutSample }) {
  return <Badge tone={sample.violations ? 'warning' : 'success'}>제약 위반 {sample.violations}개</Badge>;
}

function Preview({ project, sample }: { project: string; sample: LayoutSample }) {
  const frame = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(420);
  useEffect(() => {
    const observer = new ResizeObserver(entries => setAvailable(entries[0].contentRect.width));
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(1, (available - 20) / sample.viewport);
  const cards = ['총 자산', '이번 달 지출', '계좌 잔액', '자산 성장률', '최근 거래', '저축 목표', '예산', '자동 이체'];
  return <div className="responsive-preview-frame" ref={frame} aria-label={`${sample.viewport}px 레이아웃 미리보기`}>
    <div className="responsive-viewport" style={{ width: sample.viewport * scale, height: 236 * scale }}>
      <div className="responsive-viewport-inner" style={{ width: sample.viewport, transform: `scale(${Math.max(.05, scale)})`, fontSize: sample.font }}>
        <div className="responsive-example" style={{ width: sample.container, paddingInline: sample.padding,
          marginInline: sample.align === 'center' ? 'auto' : undefined }}>
          <header><b>{project}</b><span>자산 관리</span></header>
          <div className="responsive-example-grid" style={{ gridTemplateColumns: `repeat(${sample.columns}, ${sample.track}px)`, gap: sample.gap }}>
            {cards.slice(0, Math.max(sample.columns, 2)).map((name, index) => <article key={name}
              style={{ width: sample.card, padding: sample.inner, borderColor: sample.overflow || sample.overlaps ? '#e1a76a' : undefined }}>
              <small>{name}</small><strong>{['₩ 4,250,000', '₩ 650,000', '₩ 2,190,000', '+8.2%'][index % 4]}</strong>
              {sample.visible && <span>지난달과 비교</span>}
            </article>)}
          </div>
        </div>
      </div>
    </div>
    <p className="muted text-xs mt-2">컨테이너 {Math.round(sample.container)}px · 간격 {sample.gap.toFixed(1)}px · {sample.columns}열</p>
  </div>;
}
