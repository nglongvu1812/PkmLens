import type { CaptureEvidence } from '../types';

export default function CaptureReview({ capture, expanded = false }: { capture?: CaptureEvidence; expanded?: boolean }) {
  if (!capture || !capture.image.startsWith('data:image/jpeg;base64,')) return null;
  return <details className="capture-review" open={expanded}>
    <summary>Xem ảnh camera đã chốt</summary>
    <figure>
      <div className="capture-image" style={{aspectRatio:capture.width/capture.height}}>
        <img src={capture.image} alt="Ảnh camera dùng đối chiếu thẻ đã chốt" width={capture.width} height={capture.height} />
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={capture.quadrilateral.map(([x,y]) => `${x*1000},${y*1000}`).join(' ')} />
          {capture.quadrilateral.map(([x,y],i) => <circle key={i} cx={x*1000} cy={y*1000} r="7" data-source={capture.corner_sources[i]} />)}
          {capture.centering.status === 'measured' && capture.centering.guides?.map((line,i) =>
            <line key={'guide'+i} x1={line[0][0]*1000} y1={line[0][1]*1000} x2={line[1][0]*1000} y2={line[1][1]*1000} />)}
        </svg>
      </div>
      <figcaption>Khung #{capture.sequence} · Ảnh nét nhất trong các khung đã đối chiếu cùng bản in.</figcaption>
      <p>Điểm đặc là góc được phát hiện. Điểm rỗng là góc ước lượng.</p>
      {capture.centering.status === 'measured'
        ? <p>Tỷ lệ trên riêng ảnh này · Ngang {capture.centering.left_pct}/{capture.centering.right_pct} · Dọc {capture.centering.top_pct}/{capture.centering.bottom_pct}.</p>
        : <p>Ảnh này chưa đủ điều kiện vẽ đường đo viền.</p>}
      <p>Ảnh giữ tạm trong bộ nhớ phiên. Dừng camera vẫn xem lại được. Xóa ảnh phiên hoặc rời trang sẽ giải phóng ảnh.</p>
    </figure>
  </details>;
}
