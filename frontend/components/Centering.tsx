import type { CenteringMeasurement } from '../types';

const messages = {
  waiting_confirmation: '',
  measuring: 'Đang đối chiếu viền qua các khung hình ổn định…',
  uncertain_corners: 'Góc thẻ chưa đủ tin cậy để đo viền. Giữ rõ cả bốn góc.',
  too_tilted: 'Thẻ quá nghiêng để đo viền. Giữ thẻ phẳng hơn trước camera.',
  borderless_or_uncertain: 'Chưa thấy đủ bốn viền trong. Thẻ có thể tràn viền hoặc ảnh chưa rõ.',
  measured: 'Chưa đủ dữ liệu đo viền.',
};

export default function CenteringResult({ value, compact = false }: {
  value?: CenteringMeasurement; compact?: boolean;
}) {
  if (!value || value.status === 'waiting_confirmation') return null;
  const values = [value.score_100, value.left_pct, value.right_pct, value.top_pct, value.bottom_pct,
    value.confidence, value.reference_grade];
  const measured = value.status === 'measured' && value.unit === 'relative_ratio'
    && value.physical_calibration === false && values.every(v => typeof v === 'number' && Number.isFinite(v));
  return <div className={'centering-result' + (compact ? ' compact' : '')}>
    {!compact && <strong>Ước lượng cân viền hình học (Centering)</strong>}
    {measured ? <>
      <p className="centering-score">Cân viền {value.score_100!.toFixed(1)}/100 · Bậc tham khảo {value.reference_grade}</p>
      <p>Ngang {value.left_pct}/{value.right_pct} · Dọc {value.top_pct}/{value.bottom_pct} · Tỷ lệ tương đối</p>
      {!compact && <>
        <p>Xoay {value.roll_deg}° · Lệch phối cảnh {((value.perspective_skew_ratio ?? 0)*100).toFixed(1)}% · Lệch viền trong {value.inner_skew_deg}°</p>
        <p>Chỉ số tin cậy hình học {value.confidence!.toFixed(2)}</p>
        <details><summary>Cách tính điểm viền</summary>
          <p>Điểm = 100 − 2 × (tỷ lệ bên lớn nhất − 50). Bậc tham khảo 10 khi cả hai trục trong 55/45,
            9 trong 60/40, 8 trong 65/35, 7 trong 70/30. Mỗi 5 điểm phần trăm tiếp theo giảm một bậc.</p>
          <p>Ảnh nắn phẳng 630 × 880 px dùng tọa độ chuẩn hóa. Chưa hiệu chuẩn mm. Đây là ước lượng hình học, không phải điểm PSA chính thức.</p>
        </details>
      </>}
    </> : <>
      <p className="centering-status">{messages[value.status] || 'Chưa đủ dữ liệu đo viền.'}</p>
      {!compact && value.perspective_skew_ratio != null && <p>Lệch phối cảnh {(value.perspective_skew_ratio*100).toFixed(1)}% · Xoay {value.roll_deg}°</p>}
    </>}
  </div>;
}
