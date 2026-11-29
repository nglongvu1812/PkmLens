# HTTPS nội bộ PkmLens

Ngày 26/11/2026. Chỉ phục vụ LAN, không mở tunnel hay publish Internet.

## Truy cập

Chạy `start-pkmlens.bat` hoặc `start-all.bat`. Launcher in URL theo IP LAN tại thời điểm chạy và tự mở website HTTPS. Các URL dưới đây là ví dụ với IP `192.168.1.119` của lần kiểm chứng ngày 26/11/2026; dùng IP thực tế được in trong cửa sổ launcher.

- Web HTTPS: https://192.168.1.119:5443
- Camera: https://192.168.1.119:5443/scan
- Tải chứng chỉ CA công khai: http://192.168.1.119:5173/pkmlens-local-ca.cer
- HTTP cũ vẫn ở http://192.168.1.119:5173
- API 8100 và AI 8101 chỉ lắng nghe 127.0.0.1. Trình duyệt dùng API/WSS qua proxy cùng địa chỉ HTTPS.

## Cài chứng chỉ một lần trên thiết bị thử

Tải pkmlens-local-ca.cer từ link HTTP ở trên về thiết bị cùng mạng. Đây là CA riêng của máy PkmLens, chỉ cài trên thiết bị bạn dùng để thử. Sau khi thử có thể gỡ chứng chỉ trong phần chứng chỉ người dùng/profile đã cài.

- Android: vào Cài đặt, Bảo mật và quyền riêng tư, phần bảo mật khác/mã hóa và thông tin xác thực, Cài chứng chỉ, chọn chứng chỉ CA rồi chọn file vừa tải. Tên menu tùy hãng và phiên bản. Tham khảo [Google](https://support.google.com/pixelphone/answer/2844832?hl=en).
- iPhone/iPad: dùng Safari tải chứng chỉ, mở Cài đặt để cài profile đã tải. Sau đó vào Cài đặt chung, Giới thiệu, Cài đặt tin cậy chứng chỉ và bật tin cậy SSL cho PkmLens Local Test CA. Chỉ cài profile chưa tự bật tin cậy SSL. Tham khảo [Apple](https://support.apple.com/en-us/102390).
- Windows: mở file .cer, chọn Install Certificate, Current User, đặt vào Trusted Root Certification Authorities nếu bạn muốn trình duyệt trên máy này tin cậy. Công cụ không tự thực hiện bước này.

Sau đó mở lại URL HTTPS, cấp quyền camera và quét. Bỏ qua cảnh báo chứng chỉ đơn thuần không thay thế việc cài CA đáng tin cậy cho camera.

## Cấu hình và khóa

vite.config.ts dùng TLS có điều kiện PKMLENS_HTTPS=1, PFX được mã hóa bằng mật khẩu ngẫu nhiên. Header x-forwarded-proto=https giúp backend đặt cookie Secure. Launcher cấu hình WEB_ORIGIN với đúng IP hiện tại và các origin localhost; giữ nguyên kiểm tra Origin. Web phục vụ HTTP 5173 và HTTPS 5443, còn Core/AI chỉ lắng nghe loopback.

scripts/setup-lan-https.ps1 -LanIp 192.168.1.119 tạo CA trong CurrentUser/My với khóa CA không export được, và leaf có IP SAN cho IP LAN, 127.0.0.1 và DNS localhost. Leaf tối đa 90 ngày, không vượt hạn CA. Chạy lại giữ nguyên CA và tái sử dụng leaf còn hạn cho cùng IP.

data/lan/tls được giới hạn quyền cho user hiện tại và SYSTEM. PFX/mật khẩu không được commit và bị Vite fs.deny chặn, gồm đường dẫn trực tiếp, @fs, raw và khác chữ hoa/thường. Chỉ middleware /pkmlens-local-ca.cer cung cấp CA công khai.

Không cài thêm dependency, không sửa firewall và không đổi trusted-root store tự động. Cấu hình tham khảo [Vite 6](https://v6.vite.dev/config/server-options#server-https) và [Microsoft PKI](https://learn.microsoft.com/en-us/powershell/module/pki/new-selfsignedcertificate).

## Khởi động lại và đổi IP

Chạy lại `start-pkmlens.bat` hoặc `start-all.bat`. Launcher tự lấy IPv4 của giao diện theo tuyến mạng mặc định, gọi `scripts/setup-lan-https.ps1` với IP đó, rồi khởi động các dịch vụ và mở `https://<IP-hiện-tại>:5443`. URL camera và URL tải CA công khai cũng được in trong cửa sổ. Nếu không tìm được IPv4 LAN, launcher dùng `127.0.0.1` và thông báo chỉ có URL trên máy hiện tại.

Khi IP LAN thay đổi, chạy lại file BAT để cấp leaf cho IP mới và cập nhật WEB_ORIGIN. CA được giữ nguyên, nên thiết bị đã tin cậy CA không cần cài CA khác khi chỉ thay leaf. Launcher không cập nhật IP trong khi đang chạy và không tự cài chứng chỉ vào trusted-root store.

`stop-pkmlens.bat` quản lý cả cổng HTTPS 5443 cùng HTTP 5173 và Core/AI 8100/8101, chỉ dừng tiến trình thuộc PkmLens. Các file `start` phục vụ LAN, không tự bật tunnel Internet.

## Kiểm chứng

npm run typecheck/build đạt. scripts/browser-lan-https.cjs kiểm tra chuỗi CA/IP SAN bằng TLS thực, tải CA trên HTTP/HTTPS, từ chối file riêng/Origin lạ, cookie Secure/HttpOnly, secure context, WSS và confirmed qua YOLO thật dùng video camera tổng hợp. Test browser chỉ pin SPKI của leaf trong browser cô lập, không bỏ xác minh TLS toàn cục và không thay trusted roots. Report ở reports/lan-https.json.

Setup chạy lại đã xác nhận tái sử dụng chứng chỉ. Chưa thử cài CA hoặc camera trên điện thoại vật lý. Không chạy lại toàn bộ pytest vì không thay backend hoặc pipeline nhận diện.
