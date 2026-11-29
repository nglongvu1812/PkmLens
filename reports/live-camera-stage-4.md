# Live camera, giai đoạn 4

Ngày kiểm tra 26/11/2026.

## Đo và hiển thị

- Chỉ đo sau confirmed. Bốn góc phải có confidence tối thiểu 0.90. Điểm interpolated, predicted và fallback_estimated bị giới hạn confidence theo nguồn và bị từ chối đo.
- Homography nắn ảnh về 630 × 880 px. Gradient màu Lab và phép fit đường thẳng tìm biên trong qua phần lớn chiều dài mỗi cạnh. Dải ngoài phải đồng nhất và có màu tương thích giữa bốn cạnh, không dùng ngưỡng màu vàng/bạc cố định.
- Một contour bốn đỉnh gần Pose chỉ được dùng hiệu chỉnh khi convex, diện tích tương thích, dịch chuyển từng góc <=5% đường chéo và cả bốn cạnh đều có >=95% pixel hỗ trợ cạnh. Không dùng minAreaRect để tạo góc đo. Tất cả keypoint đầu vào vẫn phải đủ tin cậy trước bước này.
- Kiểm chứng cạnh bổ sung xử lý sai lệch tọa độ dù Pose confidence cao. Trường hợp không thấy biên đủ tin cậy trả borderless_or_uncertain và không có score.
- Độ xoay trong mặt phẳng là roll_deg. Độ lệch phối cảnh là perspective_skew_ratio, kết hợp chênh lệch cạnh đối diện, góc giữa các cạnh và biến dạng tỷ lệ khung. Đây là chỉ báo hình học, không suy ra góc nghiêng vật lý khi chưa biết camera intrinsics.
- Giới hạn lệch phối cảnh 0.12 trả too_tilted. Kiểm tra góc thiếu/confidence thấp/độ lệch lớn áp dụng ngay trên frame hiện tại.
- Số đo hợp lệ được lấy median qua ba mẫu liên tiếp, tối đa khoảng 5 lần đo/giây mỗi track. Khung/gióng được chiếu lại theo tứ giác của từng frame mới.
- WebSocket frame/identity có centering. SessionCard giữ bản đo theo track, cập nhật khi có mẫu mới và hiển thị trong phiên quét.
- Frontend hiển thị bốn vạch gióng, tỷ lệ ngang/dọc, điểm hình học, bậc tham khảo, confidence và giải thích công thức. Trạng thái measuring, too_tilted, uncertain_corners và borderless_or_uncertain không hiển thị điểm giả.

## Đơn vị và công thức

Dữ liệu có unit=relative_ratio, coordinate_space=normalized_pixels, physical_calibration=false. left_px/right_px/top_px/bottom_px là số pixel chuẩn hóa. Không có trường mm.

Tỷ lệ ngang là left/(left+right), tương tự trục dọc. Gọi W là phần trăm lớn nhất trong bốn tỷ lệ, điểm = max(0,100-2*(W-50)). Bậc tham khảo 10 đến 55/45, 9 đến 60/40, 8 đến 65/35, 7 đến 70/30, sau đó mỗi 5 điểm phần trăm giảm một bậc, tối thiểu 1. Giao diện ghi rõ ước lượng hình học và chưa hiệu chuẩn mm. Đây không phải điểm PSA chính thức.

## Chọn ngưỡng mặc định

Tìm kiếm 18 cấu hình trên 60 cảnh fit được sinh có nhãn pixel chính xác. Thứ tự mục tiêu là không có phép đo sai, tối đa số phép đo đúng, tối thiểu sai số tỷ lệ, sau đó chọn ngưỡng chặt hơn khi hòa. Một phép đo sai gồm chấm điểm mẫu không đo được, sai tỷ lệ >2 điểm phần trăm hoặc sai viền >3 pixel chuẩn hóa.

Giữ nguyên cấu hình được chọn rồi chạy 60 seed check và 60 seed test mới. Trong mỗi phần có 20 mẫu viền đo được, 40 mẫu borderless/che khuất/khung trang trí/phối cảnh lớn. Các seed tách biệt nhưng cùng họ sinh cảnh, không phải các camera vật lý độc lập.

Mặc định đã đặt trong CenteringPolicy tại services/ai/cardlens_ai/centering.py.

| Tham số | Mặc định |
|---|---|
| min_confidence | 0.90 |
| min_edge_support | 0.85 |
| max_band_std | 10.0 trong Lab 8-bit |
| max_skew_ratio | 0.12, giới hạn hình học cố định trong các cấu hình |

Fit đạt 20/20 mẫu hợp lệ, check đạt 20/20, test đạt 19/20. Không có phép đo sai trên các mẫu được thử. Sai số tỷ lệ trung bình theo mẫu của phần test là 0.263 điểm phần trăm. Đây là cấu hình tốt nhất trong lưới thử trên dữ liệu tổng hợp này. Chi tiết từng cấu hình và SHA-256 nguồn trong centering-thresholds.json.

## Loss và ngưỡng nhận diện

Quyết định triển khai giữ loss huấn luyện YOLO hiện tại. Vấn đề quan sát được là tọa độ góc còn lệch mép trong khi confidence cao, đã xử lý bằng kiểm chứng cạnh ảnh và từ chối phép đo không chắc chắn. Tối ưu loss YOLO hoặc ngưỡng nhận diện cho webcam cần bộ validation có nhãn độc lập để so sánh.

Dữ liệu nhận diện hiện có trong data/evaluation/recognition-synthetic-v1 là các crop oracle từ split test, dẫn xuất ảnh catalog và không cung cấp lớp unknown độc lập. Các kết quả benchmark cũ dùng gallery/model khác. Không dùng các dữ liệu đó để tuyên bố đã tìm được ngưỡng nhận diện tối ưu. Các ngưỡng định danh của giai đoạn 3 tiếp tục được áp dụng.

## Kiểm chứng và file thay đổi

- Module mới centering.py, evaluator ml/evaluate_centering.py và test tests/test_centering.py.
- live.py bổ sung đo, smoothing, fencing và truyền centering. detection.py chuẩn hóa mảng liên tục trước OpenCV để hỗ trợ slice tensor có kênh confidence.
- Frontend types.ts, Camera.tsx, RecognitionPanel.tsx, styles.css và component Centering.tsx bổ sung dữ liệu, khung đo và kết quả.
- scripts/browser-centering.cjs tự tạo fixture từ ảnh Alakazam local, chạy camera giả lập qua YOLO Pose thật, kiểm tra measurement, bốn guides, SessionCard, desktop/mobile và cleanup.
- scripts/browser-camera-media.cjs kiểm tra hiển thị/từ chối score với các trạng thái không chắc chắn qua fixture offline.
- Playwright camera thường kiểm tra hồi quy Charizard ex cùng ba thẻ nghiêng. Fixture media/variant kiểm tra ảnh, WebM/MP4, sửa bản in, CSV, stale/configuration fences.
- Báo cáo browser-centering.json ghi kết quả thực của luồng YOLO, gồm chỉ số tin cậy khoảng 0.934. Đây là fixture catalog trên nền tổng hợp.
- centering-pose-diagnostics.json giữ cả các ca từ chối trong sweep chẩn đoán, không được dùng như phép đánh giá camera độc lập.
- Toàn bộ pytest đạt 481 test và 19 subtest trong 152.15 giây với WEB_ORIGIN local. Typecheck/build và các kiểm tra browser trên đều đạt. Log pytest ở data/verification-deps/live-check/stage4-verified.log.
- Impeccable còn warning của ảnh preview động hiện hữu và advisory stylesheet. Đã xem kết quả desktop và mobile thực tế.

## Giới hạn còn lại

Chưa có hiệu chuẩn thước/camera hoặc tập webcam độc lập. Sai số ngoài thực tế, sleeve, ánh sáng và các layout chưa có trong dữ liệu thử có thể làm phép đo bị từ chối hoặc sai lệch. Confidence là chỉ số hình học, không phải xác suất đã hiệu chuẩn. Browser dùng bản sao database riêng. Chưa thay loss/weights hoặc tuyên bố độ chính xác mm.
