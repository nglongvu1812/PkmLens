# PkmLens

Website đồ án Học Máy dành cho người sưu tầm thẻ Pokémon: tra cứu catalog, nhận diện qua camera và đăng bán. Stack **FastAPI + React 18.3.1 + TypeScript + Vite**, YOLO26 để phát hiện thẻ, gallery ảnh và OCR để xác định bản in. **PkmLens Studio** là công cụ desktop riêng để chuẩn bị dataset, train và đánh giá model.

## Tính năng

- **Catalog:** tìm kiếm, lọc, sắp xếp theo giá tham khảo; ảnh thật, chi tiết bản in và hiệu ứng Holo theo metadata.
- **Camera live:** YOLO chạy liên tục, giữ track ID, đối chiếu qua nhiều khung hình và giữ kết quả gần nhất khi thẻ rời khung. Hỗ trợ thêm nguồn ảnh/video local.
- **Quét liên tục:** mặc định tự thêm thẻ đã xác nhận vào phiên rồi quét tiếp. Bản in trùng chờ chọn bỏ qua hoặc thêm bản nữa. Có hoàn tác, sửa bản in/biến thể và xuất CSV; chế độ quét từng thẻ cho phép xem trước khi lưu.
- **Điện thoại:** camera phủ vùng ứng dụng phía trên thanh điều hướng; giá và thông báo thêm thẻ hiện tạm thời. Màn hình xem lại hiển thị từng thẻ, giá và tổng giá tham khảo đã có.
- **Giá tham khảo:** theo bản in, biến thể và tình trạng, kèm nguồn/ngày và trạng thái giá lưu. Giá về sau vẫn cập nhật vào thẻ đã lưu trong phiên.
- **Bằng chứng AI:** ảnh chụp từ khung phù hợp, hướng dẫn chất lượng và đo căn lề khi đủ điều kiện. Có thể sửa ứng viên, tìm catalog hoặc lưu OCR chưa định danh.
- **Marketplace:** tài khoản, tin đăng có ảnh hai mặt, giỏ hàng và giao dịch bằng số dư mô phỏng; không thu tiền thật.
- **Studio:** tạo/nhập dataset YOLO, train Bbox hoặc Pose 4 góc, dừng/tiếp tục, đánh giá và đăng ký checkpoint qua validation.

## Chạy trên máy đã có dữ liệu

Mở terminal tại thư mục PkmLens:

```powershell
.\start-pkmlens.bat
```

`start-all.bat` dùng cùng launcher. Cả hai tự lấy IP LAN hiện tại, chuẩn bị chứng chỉ, chạy Core API/AI/frontend và mở địa chỉ HTTPS được in trong cửa sổ.

| Dịch vụ | Địa chỉ |
| --- | --- |
| Website | `https://<IP-LAN>:5443` |
| Camera | `https://<IP-LAN>:5443/scan` |
| Tải CA công khai qua HTTP | `http://<IP-LAN>:5173/pkmlens-local-ca.cer` |
| Core API / Swagger | `http://127.0.0.1:8100/docs` |
| AI / trạng thái sẵn sàng | `http://127.0.0.1:8101/readyz` |

Core API và AI chỉ lắng nghe trên máy chủ; trình duyệt dùng API/WebSocket qua proxy frontend. HTTP vẫn ở cổng 5173. Nếu không có IP LAN, launcher dùng `127.0.0.1` để truy cập trên máy hiện tại. Khi đổi mạng/IP, chạy lại file BAT.

```powershell
# Kiểm tra dịch vụ / chạy không mở trình duyệt
.\start-pkmlens.bat --status
.\start-pkmlens.bat --no-browser

# Dừng hệ thống / mở Studio
.\stop-pkmlens.bat
.\start-trainer.bat
```

Database riêng: `data/pkmlens.db`; không dùng tài khoản/database CardLens. Đăng ký trên web để đăng bán; mật khẩu ít nhất 12 ký tự, tin đăng cần ảnh mặt trước và mặt sau.

## Camera trên điện thoại

1. Kết nối điện thoại và máy chạy PkmLens vào cùng LAN.
2. Tải CA công khai từ `http://<IP-LAN>:5173/pkmlens-local-ca.cer`, cài và bật tin cậy theo [hướng dẫn HTTPS](reports/lan-https-guide.md).
3. Mở `https://<IP-LAN>:5443/scan`, cấp quyền camera và bắt đầu quét. Trên iPhone, cần bật tin cậy SSL cho CA sau khi cài profile.
4. Đưa thẻ vào vùng nhìn thấy, chờ xác nhận rồi thay thẻ tiếp theo. Mở phần xem lại để kiểm tra bản in, giá và các thẻ trùng.

Camera cần localhost hoặc HTTPS đáng tin cậy; IP qua HTTP không đủ điều kiện. Launcher không tự cài CA vào kho tin cậy và không tự mở tunnel Internet.

Giá tải riêng sau nhận diện nên có thể xuất hiện muộn hơn tên thẻ. `Đang lấy giá…` là yêu cầu chưa hoàn tất; `Chưa có giá` là chưa có dữ liệu phù hợp; `Chưa tải được giá` là yêu cầu gặp lỗi. Không suy ra giá từ tên thẻ hay lấy giá người bán thay cho giá tham khảo.

## Cài trên máy mới

Môi trường hướng tới **Windows**, Python **3.12** có tkinter và Node.js **20.19+ hoặc 22.12+**. Hỗ trợ CPU và GPU NVIDIA phù hợp với PyTorch CUDA 12.6.

```powershell
git clone https://github.com/nglongvu1812/PkmLens.git
cd PkmLens
```

**Repo chỉ chứa mã nguồn và tài nguyên giao diện.** Database, ảnh catalog/gallery, trọng số, index AI, video kiểm thử và `pkmlens-deploy-data.zip` nằm ngoài Git. Clone repo chưa đủ để quét thẻ.

Chuẩn bị dữ liệu/model riêng trong `data/` trước khi chạy setup. Cấu trúc chính trên máy đã cấu hình:

```text
data/
  catalog/                  JSON catalog đã tải
  gallery/                  Ảnh tham chiếu legacy
  metadata.csv              Metadata gallery legacy
  cardcorpus-snapshot/v1/    Snapshot CardCorpus
  models/
    card-detector-best.pt   Checkpoint detector
    source-result.json      Nguồn và checksum detector
    detectors.json          Registry detector
    pose-detectors.json     Registry Pose nếu có
    cardcorpus-scanner/     Bundle matcher/index/mapping CardCorpus
  pkmlens.db                SQLite riêng của PkmLens
```

`scripts/setup.ps1` tạo `.venv`, cài dependency Python/Node rồi gọi `scripts/prepare.py`. Bước chuẩn bị cần tối thiểu checkpoint và `source-result.json` khớp checksum; nó nhập các JSON catalog đã có, không tự tải đủ ảnh/model/index. Không sao chép database người dùng CardLens.

```powershell
# Chọn một cấu hình
.\scripts\setup.ps1          # CPU
# .\scripts\setup.ps1 -Cuda  # NVIDIA CUDA 12.6

.\start-pkmlens.bat
```

Launcher ưu tiên `.venv` trong PkmLens. Đường dẫn dự phòng `D:\Project\CardLens\.venv-yolo` chỉ phục vụ máy phát triển hiện tại; máy khác nên dùng môi trường riêng.

Với snapshot và bundle đã chuẩn bị, nhập catalog và ghép mapping bằng:

```powershell
$env:PYTHONPATH = "services/core-api;services/ai;."
.venv\Scripts\python.exe -m cardlens_core.cardcorpus data/cardcorpus-snapshot/v1
.venv\Scripts\python.exe scripts/prepare_cardcorpus_gallery.py
```

Các lệnh này không thay thế bước cung cấp snapshot, matcher weights và index tương thích. Với gallery legacy, xây lại index bằng `.venv\Scripts\python.exe scripts/prepare.py --index`.

## Nhận diện và dữ liệu AI

Luồng chính: **camera → YOLO/tracking → xử lý ảnh thẻ → gallery/OCR → đối chiếu theo thời gian → bản in hoặc unknown → giá tham khảo**. AI inference nằm trong service riêng, không chạy trong frontend.

- Giao diện ưu tiên Pose khi có checkpoint hợp lệ; vẫn có chế độ Bbox. Pose hiện là model thử nghiệm, chưa có đánh giá độc lập trên camera vật lý.
- OCR/embedding chạy lại khi cần theo lịch nhận diện, chất lượng và thay đổi hình ảnh. Track đã xác nhận không liên tục tạo thêm sự kiện nhận diện.
- YOLO phát hiện lớp `pokemon_card`; gallery/OCR xác định bản in. Thêm ảnh rồi xây lại gallery không yêu cầu thêm lớp card-ID vào detector.
- Thẻ ngoài catalog hoặc bằng chứng yếu giữ trạng thái chưa xác định; không tự tạo mã thẻ hay giá.
- Căn lề từ chối khi thiếu góc/biên đáng tin cậy; đây không phải chấm điểm tình trạng hay xác thực thẻ.
- YOLO dùng FP16 trên GPU và FP32 trên CPU qua `quantize`, thay cho tham số `half` đã deprecated.

Snapshot đã kiểm chứng có **67.243 bản in**, 67.085 ảnh mặt trước và 104.103 tùy chọn biến thể nguồn. Bundle đi kèm đánh chỉ mục **65.297 bản in**, với 102.185 ảnh tham chiếu. Đây là số liệu bộ local ghi trong [STATUS.md](STATUS.md), không phải dữ liệu đóng gói trong repo.

`PKMLENS_GALLERY_BACKEND` chọn `auto` (mặc định), `cardcorpus` hoặc `legacy`. Gallery legacy có 127 ảnh; CSV dùng cột `image_path,card_id,name,set,number,rarity`. `ml/benchmark.py` giữ backend legacy mặc định và hỗ trợ CardCorpus.

Launcher bật `PKMLENS_LIVE_PRICE_FETCH=1` để tra giá qua TCGdex/TCGplayer/Cardmarket khi thiếu giá lưu phù hợp. Nguồn online và tỷ giá cần mạng; không phải mọi thẻ/biến thể đều có giá. Giá tham khảo tách khỏi giá người bán; tình trạng NM và hệ số điều chỉnh tình trạng là giả định thực nghiệm, chưa hiệu chỉnh thị trường.

Các ngưỡng nhận diện/chất lượng nằm trong [recognition_config.py](services/ai/cardlens_ai/recognition_config.py), được kiểm tra khi khởi động AI. Khởi động lại service sau khi đổi biến môi trường. Không lấy độ tương đồng ảnh hay mAP synthetic làm xác suất nhận diện đúng trên điện thoại.

## Huấn luyện bằng PkmLens Studio

1. Mở `start-trainer.bat`.
2. Tab **Dữ liệu**: tạo cảnh synthetic từ ảnh full-card hoặc nhập dataset YOLO một lớp đã có nhãn. Bộ local hiện có `cards-synthetic-v2` và `cards-pose-synthetic-v1`.
3. Tab **Huấn luyện** dành cho Bbox; tab **Pose** dành cho góc TL/TR/BR/BL. Pose tạo head YOLO26n/s `[4,3]` và chuyển weights tương thích từ checkpoint local, không tải weights ngầm.
4. Chọn CPU/GPU, epochs, batch và image size; xem log/metric thật. Dừng giữ checkpoint; dùng `resume.pt` tiếp tục run chưa hoàn tất với cùng dataset/config.
5. Đánh giá held-out test riêng rồi đăng ký checkpoint qua validation. Dừng camera, tải lại trang và chọn model trước khi quét tiếp.

`best.pt` phục vụ inference; `resume.pt` giữ optimizer cho run bị ngắt. Run đã hoàn tất cần bắt đầu lượt fine-tune mới. Train/validation/test synthetic tách theo nhóm ảnh nguồn; metric synthetic không chứng minh độ chính xác camera thật. Export ONNX đã có kiểm chứng CPU; TensorRT chưa khả dụng trong lần kiểm tra ghi lại. Xem [kết quả kiểm chứng](reports/verification.md) và [báo cáo ONNX](reports/onnx-pose-verification.json).

## Cấu trúc dự án

| Thư mục | Nội dung |
| --- | --- |
| `frontend/` | React, marketplace, camera và phiên quét |
| `services/core-api/cardlens_core/` | FastAPI, tài khoản, catalog, giá, tin đăng và cổng WebSocket |
| `services/ai/cardlens_ai/` | YOLO, tracking, gallery, OCR và căn lề |
| `desktop/` | PkmLens Studio bằng tkinter |
| `ml/` | Dataset, train, benchmark, calibration và export |
| `scripts/` | Setup, launcher, HTTPS và kiểm tra trình duyệt |
| `tests/` | Kiểm thử backend và pipeline AI |
| `reports/` | Kết quả đo, phương pháp và giới hạn kiểm chứng |
| `public/vendor/poke-holo/` | Tài nguyên Holo, mã nguồn gốc và giấy phép |

Chạy phát triển HTTP trên localhost bằng `scripts/dev.ps1` khi các cổng liên quan đang trống. `npm run dev` chỉ chạy frontend; nhận diện/catalog/giá cần các service tương ứng. Với frontend tách backend, cấu hình `VITE_API_URL` và tùy chọn `VITE_WS_URL` theo [.env.example](.env.example); frontend tĩnh một mình không cung cấp nhận diện hay giá.

## Kiểm tra

```powershell
$env:PYTHONPATH = "services/core-api;services/ai;."
$env:WEB_ORIGIN = "http://127.0.0.1:5173,http://localhost:5173"
.venv\Scripts\python.exe -m pytest -q
npm.cmd run typecheck
npm.cmd run build

node scripts/check-poke-holo-source.cjs
node scripts/check-poke-holo.cjs
node scripts/check-track-motion.cjs
```

Lần kiểm tra trước khi đồng bộ mã nguồn ngày **29/11/2026**: **565 test và 19 subtest đạt**, frontend typecheck/build và ba kiểm tra Node ở trên đạt. Đây là kết quả của mã nguồn tại lần chạy đó, không thay thế đánh giá thiết bị thật.

Kiểm tra trình duyệt cần hệ thống đang chạy, Playwright và Chrome. Đặt `PLAYWRIGHT_MODULE`/`CHROME_PATH` theo vị trí đã cài nếu cần; một số bài cần fixture trong `data/evaluation/`:

```powershell
node scripts/browser-visual.cjs
node scripts/browser-scan-feedback.cjs
node scripts/browser-camera.cjs
node scripts/browser-lan-https.cjs
```

Bài dùng fixture HTTP/WS kiểm tra giao diện; bài camera giả lập có thể chạy YOLO thật trên video tổng hợp. Cả hai không phải đánh giá camera vật lý độc lập. Script trình duyệt có thể ghi dữ liệu kiểm thử/phiên quét vào database PkmLens; `browser-smoke.cjs` còn tạo tài khoản kiểm thử.

## Phạm vi và tài liệu

Dự án phục vụ demo học thuật local/LAN; không bật thanh toán thật hoặc tự triển khai công khai. Chưa có bộ ảnh webcam/open-set độc lập để kết luận độ chính xác và tốc độ ngoài thực tế. Người dùng vẫn cần đối chiếu bản in; nhận diện bản in trùng không chứng minh là hai bản sao vật lý. Phiên xem lại không thay thế quản lý tồn kho bản sao.

- [PRODUCT.md](PRODUCT.md): mục đích và nguyên tắc sản phẩm.
- [SPEC.md](SPEC.md): kiến trúc, tiêu chí nghiệm thu và ranh giới.
- [STATUS.md](STATUS.md): tiến độ và các lần kiểm chứng.
- [HTTPS LAN](reports/lan-https-guide.md), [luồng quét cầm tay](reports/handheld-scan-workspace.md) và [phản hồi/đồng bộ giá](reports/scanner-feedback.md).

## Nguồn và ghi công

- [CardCorpus](https://github.com/cardcorpus/pokemon-card-dataset): catalog, giữ nguồn và giấy phép CC BY 4.0 của dataset; hình ảnh/nhãn hiệu có quyền riêng của chủ sở hữu.
- [TCGdex](https://tcgdex.dev/): metadata, ảnh và dữ liệu giá có nguồn TCGplayer/Cardmarket.
- [pokemon-cards-css](https://github.com/simeydotme/pokemon-cards-css) của Simon Goellner: hiệu ứng Holo. Mã nguồn, phiên bản và GPLv3 được giữ tại [public/vendor/poke-holo](public/vendor/poke-holo/README.md).
- [PokéBooth](https://pokebooth.com/#/market): tham chiếu giao diện do chủ dự án cung cấp; không sao chép thương hiệu, đánh giá hoặc người bán.
- Backend/công cụ ML dùng lại phần phù hợp từ source local CardLens; không sửa dự án đó hay dùng chung database người dùng.
