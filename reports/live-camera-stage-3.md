# Live camera, giai đoạn 3

Ngày kiểm tra 26/11/2026.

## Chức năng

- Default consensus giảm từ ba xuống hai frame. Hai frame phải cùng card ID. Reprint cùng tên được đối chiếu như các printing riêng.
- Live track trả confirmed khi đạt consensus. Pipeline ảnh đơn tiếp tục cung cấp candidates và bằng chứng để luồng live quyết định theo thời gian.
- Chốt ngay chỉ áp dụng khi verdict đủ điều kiện, có ít nhất hai ứng viên, không có xung đột OCR và đạt một trong hai điều kiện sau.
  - Similarity >= max(.92, ngưỡng cấu hình), fused margin >= max(.08, ngưỡng cấu hình), number OCR confidence >= .85 và number/total đều khớp.
  - Similarity >= max(.97, ngưỡng cấu hình), fused margin >= max(.12, ngưỡng cấu hình), name_match đáng tin cậy.
- Chất lượng ảnh, các ngưỡng similarity/margin thông thường và veto về OCR vẫn được áp dụng.
- Camera và video tự thêm một mục phiên quét cho mỗi track/generation. Ảnh tĩnh mặc định lưu thủ công và có nhãn ảnh lặp.
- Sửa bản in bằng ứng viên hoặc tìm kiếm cập nhật đúng mục phiên quét. Lựa chọn thủ công được lưu theo track, duy trì khi chuyển qua track khác và khi có frame AI mới.
- Phản hồi giá mang thứ tự request theo track để kết quả cũ không ghi đè request mới.
- Danh sách ứng viên và tìm kiếm nằm trong mục thu gọn Đổi bản in khác. Kết quả chính hiển thị một thẻ, có trạng thái Đã chốt thẻ.
- Nút lưu đổi thành Cập nhật thẻ trong phiên khi mục phiên đã tồn tại.

## File thay đổi trong bước 3

- Backend AI gồm recognition_config.py, identity.py, live.py.
- Frontend gồm Camera.tsx, RecognitionPanel.tsx, styles.css.
- Tests gồm test_live.py, test_recognition_policy.py, test_pose_live_integration.py.
- Scripts browser-camera.cjs, browser-camera-media.cjs, browser-variant-selection.cjs, browser-camera-ai-media.cjs được cập nhật theo giao thức confirmed.
- STATUS.md và các báo cáo browser được cập nhật.

## Kiểm chứng

- Toàn bộ pytest đạt 463 test và 19 subtest với WEB_ORIGIN=http://127.0.0.1:5173,http://localhost:5173.
- Typecheck và build đạt.
- Test kiểm tra chốt ngay khi bằng chứng mạnh, từ chối margin/OCR yếu hoặc mâu thuẫn, hai frame phải cùng printing, và cache sau confirmed.
- Playwright YOLO thật qua camera giả lập đạt ở Pose và bbox. Tự thêm một mục trước thao tác xác nhận, ứng viên ẩn mặc định, sửa bản in không tạo mục thứ hai và lựa chọn vẫn giữ qua frame mới. Ba thẻ nghiêng được nhận diện, ID/corners đối chiếu với nhãn tổng hợp.
- Bbox xác nhận Charizard ex #223 bằng một vote trong 3315 ms gồm khởi động. Số đo từ cảnh tổng hợp, chi tiết trong browser-camera-bbox.json.
- Browser fixture offline media kiểm tra weak/reject, manual override trước AI result cũ, configuration fence, cleanup, ảnh, WebM/MP4 và desktop/mobile.
- Browser fixture biến thể kiểm tra lựa chọn, giá theo biến thể, sửa printing trong cùng mục phiên, undo và CSV.
- Impeccable báo warning kích thước ảnh preview hiện hữu và advisory của stylesheet. Giao diện thực tế đã được xem ở desktop/mobile.

## Giới hạn

Ngưỡng chốt ngay là điều kiện bảo thủ của demo, chưa được hiệu chuẩn trên bộ webcam độc lập. Bằng chứng real-YOLO dùng camera giả lập và cảnh tổng hợp. Kiểm tra browser chạy trên bản sao SQLite riêng tại data/verification-deps/live-check/browser.db. Endpoint lưu scan hiện hữu vẫn ghi lịch sử cho thao tác sửa thủ công, còn mục phiên quét trong trình duyệt được thay thế theo track. Giai đoạn 4 centering chưa triển khai.
