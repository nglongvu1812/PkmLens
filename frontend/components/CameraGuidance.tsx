import { CheckCircle, Info } from '@phosphor-icons/react';
import type { CameraFeedback } from '../types';

const messages = {
  too_dark: 'Ảnh đang tối. Thêm ánh sáng đều lên mặt thẻ.',
  too_small: 'Thẻ còn nhỏ trong ảnh. Đưa thẻ gần camera hơn.',
  blurred: 'Ảnh chưa nét. Giữ thẻ và camera ổn định.',
  corners_uncertain: 'Để lộ rõ cả bốn góc và giữ thẻ trong khung.',
  too_tilted: 'Giữ mặt thẻ phẳng hơn trước camera để đo viền.',
  steady: 'Giữ thẻ ổn định để đối chiếu bản in.',
  confirmed: 'Đã chốt thẻ. Giữ ổn định để đối chiếu viền.',
};
const positions = ['góc trên trái', 'phía trên', 'góc trên phải', 'bên trái', 'giữa thẻ', 'bên phải',
  'góc dưới trái', 'phía dưới', 'góc dưới phải'];

export default function CameraGuidance({ feedback }: { feedback?: CameraFeedback }) {
  if (!feedback) return null;
  const message = feedback.code === 'bright_region'
    ? `Vùng sáng mạnh ở ${positions[feedback.region ?? 4] || 'trên thẻ'}. Kiểm tra phản chiếu và đổi góc chiếu sáng.`
    : messages[feedback.code];
  return <div className={'camera-guidance ' + feedback.code} role="status" aria-live="polite">
    {feedback.code === 'confirmed' ? <CheckCircle size={20} /> : <Info size={20} />}
    <span>{message}</span>
  </div>;
}
