# Quét chồng thẻ liên tục

Ngày kiểm tra 26/11/2026. Triển khai mục 4 của đề xuất nâng cấp camera.

## Hành vi

- Đưa từng lá vào khung. Khi đã confirmed và ảnh usable, phiên thêm một dòng cho lá đó, cập nhật tổng số lá và số bản in khác nhau. Thông báo và tổng lá hiện ngay dưới camera.
- Một track/generation chỉ tự thêm một lần. Frame lặp, identity lặp, xóa hoặc hoàn tác không tự thêm lại.
- Track mới có card ID đã nằm trong phiên được đưa vào hàng chờ. Bỏ qua không tăng số lượng và không gọi scan/record. Thêm bản nữa chấp nhận một lá riêng. Các track trùng xuất hiện đồng thời cũng được xử lý.
- Đối chiếu trùng theo đúng printing/card ID, không theo tên. Đây không phải nhận dạng dấu vân tay của lá vật lý. Người dùng quyết định đó là cùng lá đưa lại hay một bản sao khác.
- Âm 880 Hz nhẹ khoảng 150 ms phát khi thêm, có checkbox tắt âm. Một batch phát một âm và các lần quá sát nhau được gộp. Thông báo chữ vẫn dùng được nếu AudioContext bị chặn hoặc không có.
- Media và AudioContext đóng khi dừng/rời trang. Danh sách và hàng chờ trùng còn sau khi dừng camera. Rời trang giải phóng phiên, cần xuất CSV để giữ danh sách.
- Mỗi dòng tương ứng một lá trong CSV, gồm cả các dòng cùng card ID đã được chấp nhận riêng.
- Sửa bản in ở mỗi dòng dùng lại RecognitionPanel, tìm catalog và chọn biến thể. Hoạt động khi track đã hết hoặc camera đã dừng. Không chạy lại AI để chỉnh danh sách. Đổi một lá không đổi các lá khác cùng bản in.
- Hoàn tác cập nhật cả số đếm và màn sửa. Giá trả về muộn bị chặn sau sửa/xóa/hoàn tác; lựa chọn biến thể đang chỉnh không bị phản hồi giá làm nhảy về mặc định. Xóa ảnh phiên cũng loại ảnh khỏi hàng chờ trùng, session và undo.

## Phạm vi lưu trữ

Giữ nguyên API scan/record và cơ chế saved hiện có. Chỉ lượt được chấp nhận mới được ghi nhận. Số lượng là số lá trong phiên trên trang, không bổ sung sổ kho bền vững hoặc bảng nhận dạng lá vật lý. Xóa/hoàn tác phiên không hoàn tác lịch sử scan hoặc mục đã lưu của tài khoản. Ảnh vẫn chỉ ở RAM, không gửi vào scan/record, CSV hoặc localStorage.

## Kiểm chứng

- npm run typecheck và npm run build đạt, React vẫn major 18, không thêm dependency.
- scripts/browser-stack-scan.cjs đạt trên bản build với API/WS fixture và camera giả lập. Kiểm tra unknown/ảnh không usable, chống lặp frame, trùng track mới, bỏ qua/thêm bản nữa, nhiều track cùng bản in, đếm bản in, âm/tắt âm, lỗi AudioContext, đóng tài nguyên, xóa ảnh hàng chờ, sửa sau dừng, khôi phục biến thể, hoàn tác trong màn sửa, CSV và giá muộn. Có kiểm tra desktop 1440 px/mobile 390 px, nút tối thiểu 44 px và không tràn ngang.
- browser-camera-media.cjs chế độ offline và browser-variant-selection.cjs đạt, gồm ảnh/video, cấu hình, cleanup, lựa chọn biến thể và xuất CSV.
- browser-camera.cjs đạt qua YOLO Pose thật trên camera giả lập Charizard và cảnh ba thẻ nghiêng. Có confirmed và track ổn định, pause/resume/stop đạt. Đây là hồi quy tổng hợp, không phải kiểm tra webcam vật lý.
- browser-centering.cjs đạt với Alakazam qua YOLO Pose thật và camera giả lập. Bốn đường đo, ảnh chốt, session, xóa ảnh và desktop/mobile tiếp tục đạt.
- Đã xem screenshot desktop/mobile. Impeccable báo cảnh báo img preview động hiện hữu cùng advisory stylesheet. Không thay thế nguồn preview động bằng ảnh tĩnh.
- Không chạy lại toàn bộ pytest vì lần này chỉ sửa frontend và browser tests. Kết quả 492 test + 19 subtest của backend ở báo cáo trước vẫn là kết quả lịch sử, không được tính thành lượt chạy mới.

## File

- frontend/pages/Camera.tsx
- frontend/components/RecognitionPanel.tsx
- frontend/styles.css
- scripts/browser-stack-scan.cjs
- scripts/browser-camera-media.cjs, sửa selector nút xóa để phân biệt với nút sửa mới
- reports/browser-stack-scan.json và báo cáo YOLO/browser được làm mới
- STATUS.md và báo cáo này

## Giới hạn

Chưa đánh giá quét chồng bằng webcam vật lý hoặc nghe âm qua loa thật. Không nhìn xuyên chồng thẻ; cần thay từng lá để camera thấy mặt trước. Các lá cùng bản in cần người dùng quyết định khi xuất hiện lại. Chưa thêm persistence cho phiên/số lượng. Không đổi loss, ngưỡng nhận diện, backend, thanh toán hoặc triển khai.
