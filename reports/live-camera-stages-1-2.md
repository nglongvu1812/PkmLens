# Live camera, giai đoạn 1 và 2

Ngày kiểm tra 26/11/2026. Phạm vi dừng sau giai đoạn 2.

## Giai đoạn 1

- Pose tự bật khi có checkpoint hợp lệ. YOLO tiếp tục là bộ dò thực tế.
- Giữ từng keypoint hợp lệ cùng confidence, sửa thứ tự góc và dùng hướng gần track trước.
- Adaptive EMA đi theo chuyển động bbox. Điểm thiếu ưu tiên trạng thái trước trong timeout 2 giây, sau đó có thể nội suy khi đủ ba điểm. Khi thiếu bằng chứng dùng outline ước lượng có confidence thấp.
- WebSocket gửi nguồn từng góc, confidence từng góc, confidence tứ giác và cờ không chắc chắn. Mất track hoặc mất chất lượng vô hiệu hóa nhận diện.
- Polygon, bốn marker, nét đứt và nhãn góc ước lượng hoạt động trên desktop/mobile.
- Sau bước này đã đạt riêng 66 test pose/tracking, typecheck/build và Playwright Pose với một thẻ thẳng cùng ba thẻ nghiêng có nhãn góc.

Các file chính gồm detection.py, live.py, Camera.tsx, RecognitionPanel.tsx, styles.css, test_pose_runtime.py, test_pose_live_integration.py, scripts/browser-camera.cjs.

## Giai đoạn 2

- OCR có worker riêng chạy đồng thời với embedding và truy xuất. RapidOCR giữ một worker để tránh dùng chung bộ nhận chữ đồng thời.
- Hai hướng ảnh stack thành tensor [2,3,224,224] và gọi backbone một lần. Sau khi track xác lập hướng, lần nhận diện tiếp có thể dùng một ảnh. OCR chỉ đọc thêm hướng khi bằng chứng hướng đầu chưa đủ.
- DINOv2 legacy và CardCorpus PyTorch đều có đường batch. Chọn tối ưu batch và tái sử dụng worker GPU trong các lựa chọn của yêu cầu.
- Tra cứu độc lập number/total qua inverted index và cosine với vector ứng viên, sau đó hợp nhất theo card ID. OCR confidence dưới .85 không được dùng để quyết định số thẻ. Các veto về số, set code, tên và ngôn ngữ tiếp tục áp dụng.
- Full-card embedding kết hợp pHash và vector PCA của crop artwork từ ảnh tham chiếu sẵn có. Trọng số bổ sung tổng cộng tối đa .10, full-card similarity vẫn phải vượt ngưỡng hiện hành.
- Cache theo track/generation có pHash Hamming <=5, kiểm tra thumbnail/footer, chất lượng, độ ổn định bbox và TTL 12 giây. Hết TTL yêu cầu nhận diện lại. Thay thẻ/mất track đổi generation. Refresh cùng thẻ giữ generation và tăng revision để loại kết quả cũ.
- WebSocket dùng queue một frame mới nhất ở gateway và AI. Nhịp tối thiểu 33 ms, recognition có hai slot dùng GPU worker chung.
- Timing frame tách detection/tracking, crop/rectify, queue và total. Identity có timing embedding, OCR, retrieval, fusion và total.

Các file chính gồm pipeline.py, large_gallery.py, visual_signals.py, identity.py, live.py, recognition_config.py, live_scan.py, Camera.tsx, các test tương ứng và script Playwright.

## Kiểm chứng

- Toàn bộ pytest đạt 461 passed và 19 subtests passed trong 137.18 giây, với cấu hình origin local bên dưới. Typecheck và build đều đạt.

- Unit test gọi trực tiếp _forward_batch xác nhận backbone nhận hai ảnh trong một lần forward.
- Test concurrency dùng Event xác nhận OCR và embedding cùng đang chạy.
- Hook trên backbone matcher thật ghi nhận [2,3,224,224] mỗi lần nhận diện hai hướng. Kết quả cả hai hướng là base1:1:en.
- Đo sau warm-up trên GTX 1660 Ti, sáu lần mỗi hướng. Ảnh thẳng trước/sau 303.00/310.25 ms. Ảnh ngược trước/sau 295.70/296.45 ms. Mẫu này chưa chứng minh tăng tốc one-shot. Chi tiết trong live-recognition-latency.json.
- Playwright chạy YOLO thật trên camera giả lập, kiểm tra Charizard ex #223 qua ba frame, sửa bản in, lưu phiên, pause/resume và giải phóng media. Pose và bbox đều kiểm tra ba thẻ nghiêng, ID ổn định và sai lệch góc trong .05 tọa độ chuẩn hóa so với nhãn.
- Mobile 390px xác nhận đủ polygon và trang không tràn ngang. Screenshot trong .impeccable/review/live-corners-mobile-pose.png và live-corners-mobile-bbox.png.
- Impeccable trả advisory của stylesheet hiện hữu, không có finding bắt buộc.

## Giới hạn và quyết định triển khai

- Browser dùng cảnh tổng hợp và fake camera. Độ chính xác webcam vật lý cần đánh giá riêng.
- Artwork dùng PCA trên crop cố định cùng pHash cho printing có ảnh tham chiếu local. Các ứng viên còn lại giữ full-card và OCR. Coverage bổ sung phụ thuộc ảnh sẵn có, cần nạp lại process sau khi thay thư mục tham chiếu.
- Nội suy ba góc dùng giả định gần hình bình hành, confidence .35. Outline contour/minAreaRect/bbox ghi rõ fallback_estimated.
- Tạo .venv riêng với dependency dự án, CUDA PyTorch và pi-heif cần bởi Ultralytics. Browser dùng bản sao SQLite tại data/verification-deps/live-check/browser.db.
- Test dùng WEB_ORIGIN=http://127.0.0.1:5173,http://localhost:5173, tương ứng dev local. Wildcard origin mặc định hiện có trong backend làm test chặn origin thất bại nếu bỏ biến này.
- Giai đoạn 3 và 4 được để lại theo yêu cầu dừng của chủ dự án.

Nguồn tham khảo kiến trúc đa tín hiệu là [pokeum](https://github.com/TBLgGamin/pokeum).
