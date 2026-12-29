# AEM Toolkit

Chrome Extension (Manifest V3) tối giản dành cho developer để inspect các live website **Adobe Experience Manager (AEM)**: AEM detection, Core Components, clientlibs, DAM assets, AEM Grid, Sling JSON và Data Layer.

## Tính năng chính

- **Integrated Side Panel & Separate Window**: Chuyển đổi mượt mà giữa Chrome Side Panel và cửa sổ rời ngay trên thanh header (hoặc trong Options), tự động đồng bộ tab đang xem và không bị xung đột trạng thái.
- **Dark / Light Theme**: Tự động theo hệ thống (OS) và có nút chuyển nhanh Light/Dark ngay trên header (đồng bộ với trang Settings).
- **Live Page Tools**:
  - **Inspect**: Hover để xem Box Model & AEM component; click để xem Ancestor Chain, Sling `@type`, `data-cmp-data-layer`, Box Model, Computed Styles và `data-*` attributes.
  - **Outlines**: Vẽ khung AEM components trên trang kèm lọc nhanh theo các layer có mặt.
  - **Grid**: Hiển thị trực tiếp các cột `.aem-GridColumn`, `.responsivegrid`, `.parsys` và kích thước pixel.
- **Components / Clientlibs / DAM**:
  - Component Tree & Grouped view kèm filter động.
  - Phân tích clientlibs (`/etc.clientlibs/`, `/etc/designs/`, `/libs/`, `/apps/`, hash, render-blocking, size).
  - Quét `/content/dam/`, `.coreimg.*` và Dynamic Media / Scene7.
- **Sling**:
  - Fetch & highlight JSON cho `.model.json`, `.1.json`, `.infinity.json`, `/jcr:content.json` hoặc custom suffix.
  - AEM URL Shortcuts (`?wcmmode=disabled`, `?debugClientLibs=true`, Toggle `/editor.html`, Page Properties, CRX/DE).
  - Inspect Cache / CDN response headers và `window.adobeDataLayer` / `data-cmp-data-layer`.

## Cài đặt / Reload
1. Mở `chrome://extensions/` (hoặc `edge://extensions/`) → bật **Developer mode**.
2. Chọn **Load unpacked** (hoặc bấm **Reload**) tại thư mục `aem-toolkit`.
3. Click biểu tượng **AEM Toolkit** để mở.

## Tác giả & Giấy phép
- **Author:** Tran Huu Nhan
- **Mục đích:** Công cụ developer cá nhân phục vụ debug AEM production & live-site inspection.
- **License:** MIT License — hoàn toàn miễn phí cho mọi mục đích sử dụng cá nhân & thương mại (xem [LICENSE](./LICENSE)).
