# Hướng dẫn camera và ảnh đối chiếu

Ngày kiểm tra 26/11/2026. Phạm vi triển khai là hai mục đã ưu tiên trong đề xuất.

## Hướng dẫn trực tiếp

- Dùng quality và tứ giác của frame hiện tại, không gọi thêm embedding/OCR.
- Có gợi ý cho ảnh tối, vùng sáng mạnh, thẻ nhỏ, ảnh mờ, góc chưa rõ, độ nghiêng lớn và trạng thái đã chốt.
- Chia crop thành chín vùng. Một vùng được đánh dấu sáng mạnh khi ít nhất 35% pixel có mức xám >250, độ sáng trung bình >=240 và độ lệch chuẩn <18. Tối đa hai vùng được tô.
- Vùng được chiếu lại qua homography theo tứ giác, còn tên vị trí dựa trên tọa độ màn hình. Thẻ xoay 180 độ không làm nhãn góc trên phải chỉ nhầm phía.
- Đây là gợi ý kiểm tra phản chiếu từ clipping pixel. Một vùng in trắng tự nhiên cũng có thể tạo gợi ý, nên giao diện không khẳng định đã phát hiện lóa vật lý.
- Hướng dẫn áp dụng cho track đang được chọn. Text có role=status và aria-live=polite, vùng tô dùng SVG.

## Ảnh nét nhất khi chốt

- Tái sử dụng BestFrame hiện có. Chỉ giữ các khung đã cùng xác nhận một card ID, chọn khung có sharpness lớn nhất trong nhóm đó.
- Crop giữ một khoảng xung quanh bốn góc để người dùng nhìn thấy vị trí mép thực tế. Cạnh dài ảnh xem lại tối đa 576 px.
- Ảnh JPEG chỉ được mã hóa sau confirmed. Identity gửi ảnh theo sự kiện nhận diện cùng frame sequence, card ID nguồn, các góc và provenance/confidence. Frame tracking chỉ gửi evidence_sequence.
- Có tính đường đo riêng trên đúng ảnh đóng băng nếu ảnh đó đủ điều kiện. measurement_scope=single_frame và không kèm score_100/reference_grade, tránh gán điểm đã làm mượt từ frame khác lên ảnh này.
- Panel tự mở ảnh sau khi chốt. Người dùng có thể đóng mục ảnh. Phiên quét cũng có mục xem ảnh riêng.
- Manual printing correction được giữ nguyên. Bằng chứng ảnh của cùng track đi cùng mục phiên mà không thêm thẻ trùng.

## Vòng đời ảnh và lỗi

Ảnh được giữ tạm trong RAM phía AI/trình duyệt, không ghi vào database, server file hoặc localStorage. Các test browser tạo screenshot từ fixture tổng hợp để kiểm tra giao diện.

Dừng camera giải phóng media/WS và trạng thái AI. Ảnh trong danh sách phiên vẫn xem lại được. Xóa ảnh phiên loại ảnh khỏi tracks, session, undo và gửi clear_evidence đến AI. Frame mới hoặc identity đến muộn của track đã xóa không thể thêm lại ảnh. Rời trang giải phóng trạng thái phiên ở client.

Thay track/generation xóa ảnh nguồn cũ ở AI. Refresh cùng thẻ có thể giữ ảnh nét hơn đã chốt. Worker tạo ảnh vẫn được kiểm tra epoch/generation/revision trước khi áp dụng. Nếu riêng việc tạo ảnh thất bại, kết quả nhận diện confirmed vẫn được giữ.

## Kiểm chứng

- Unit tests kiểm tra vị trí vùng sáng cả khi thẻ xoay, các mã hướng dẫn, kích thước JPEG, khớp metadata frame và các trạng thái góc ước lượng.
- Test WebSocket xác nhận chọn khung nét hơn trong hai khung cùng card, xóa ảnh sau khi chốt, xóa khi worker còn chạy và lỗi encoder không làm mất nhận diện.
- Replay browser kiểm tra gợi ý/vùng tô, ảnh tự mở, bốn marker, xóa ảnh và chống tái xuất hiện sau identity đến muộn.
- Browser YOLO Pose thật trên camera giả lập Alakazam đã xem ảnh, bốn góc, viền, SessionCard và xem lại sau khi dừng. Kiểm tra desktop/mobile, xóa ảnh và cleanup đều đạt.
- Camera Pose/bbox hồi quy với Charizard và ba thẻ nghiêng tiếp tục đạt. Fixture biến thể, media WebM/MP4 và CSV tiếp tục được kiểm tra.
- Typecheck/build đạt. Pytest đầy đủ đạt 492 test và 19 subtest trong 142.35 giây với WEB_ORIGIN local. Log ở data/verification-deps/live-check/coaching-verified-final.log.
- Impeccable còn cảnh báo ảnh preview động hiện hữu cùng advisory stylesheet. Đã xem ảnh giao diện thực ở desktop/mobile.

## File thay đổi

Backend gồm detection.py, live.py và module live_feedback.py. Frontend gồm types.ts, Camera.tsx, RecognitionPanel.tsx, styles.css và các component CaptureReview.tsx, CameraGuidance.tsx. Tests mới ở test_live_feedback.py. Browser scripts camera-media và centering bổ sung kiểm tra tương ứng. STATUS.md và báo cáo browser được cập nhật.

## Giới hạn

Chưa đánh giá hai tính năng này bằng webcam vật lý. Gợi ý chất lượng là heuristic và sharpness có thể bị ảnh hưởng bởi nhiễu. Ảnh chốt được chọn trong những frame pipeline đã đối chiếu, không tìm cực đại trên mọi frame của video. Vẫn áp dụng các giới hạn về centering và ngưỡng nhận diện đã ghi trong báo cáo giai đoạn 4.
