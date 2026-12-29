# AEM Toolkit

Chrome Extension (Manifest V3) dành cho developer để inspect và phân tích các live website **Adobe Experience Manager (AEM)** thông qua HTML, Clientlibs, DOM elements, Box Model, Ruler, DAM assets, Sling JSON endpoints và Dispatcher headers.

## Tính năng nổi bật

### 1. Live Page Tools Dock (Trực tiếp trên trang)
- **Inspect (Deep Box-Model Inspector)**: Hover để xem trực tiếp Margin / Border / Padding / Content + tên AEM component; click để mở Deep Inspector (AEM Ancestor Breadcrumb, Sling `@type`, `data-cmp-data-layer`, Computed Styles có color swatch, Attributes, Direct Children, Outer HTML, Copy Selector/XPath/HTML).
- **Ruler (Thước đo Pro)**:
  - Thanh thước pixel dọc & ngang theo viewport + crosshair tọa độ `(X, Y)`.
  - **Click vào element A rồi hover element B**: tự động vẽ đường đo khoảng cách pixel giữa 2 element (giống Figma/Redlines).
  - **Kéo thả (Drag-to-Measure)**: kéo vùng bất kỳ để đo `W × H` theo pixel.
- **Outlines theo Layer**: Vẽ khung tất cả AEM components kèm kích thước, có thanh lọc bật/tắt từng layer trực tiếp (`Core`, `XF`, `CF`, `EDS`, `SPA`, `Grid`, `Custom`).
- **AEM Grid Overlay**: Hiển thị trực tiếp các cột `.aem-GridColumn`, `.responsivegrid`, `.parsys` cùng class breakpoint (`default--6`, `phone--12`, v.v.) và chiều rộng pixel.

### 2. Deep Inspect & Component Tree
- **Live CSS Selector Tester**: Nhập bất kỳ selector nào (VD: `.cmp-teaser`, `[data-cmp-is]`) để highlight toàn bộ element khớp trên trang.
- **Component Tree / Grouped / List**: Xem cây phân cấp cha-con của AEM components, gộp nhóm theo type hoặc danh sách chi tiết.

### 3. Sling Lab (JSON Selectors & AEM Power Tools)
- **Sling JSON & Model Explorer**: Fetch trực tiếp & xem preview JSON ngay trong Side Panel (kèm HTTP status, size, latency, Open Tab, Copy) cho:
  - `.model.json`
  - `.1.json`, `.2.json`, `.3.json`, `.tidy.1.json`, `.infinity.json`, `.-1.json`
  - `/jcr:content.json`, `/jcr:content.1.json`, `/jcr:content.infinity.json`
  - Custom suffix bất kỳ (VD: `.sitemap.xml`, `.caas.json`, ...)
- **AEM Modes & Shortcuts**: Mở nhanh `?wcmmode=disabled`, `?debugClientLibs=true`, `?debug=layout`, bật/tắt `/editor.html`, **Page Properties**, **CRX/DE Lite**.
- **Dispatcher, CDN & Exposure Check**:
  - Đọc Response Headers (`X-Dispatcher`, `X-Cache`, `Age`, `Cache-Control`, `Server`, `Via`, `X-Vhost`, `CF-Cache-Status`, ...).
  - Chạy **Dispatcher Exposure Check** kiểm tra nhanh xem `.model.json`, `.1.json`, `.infinity.json`, `/jcr:content.json`, `/content.1.json`, `/libs/granite/core/content/login.html` có bị expose (`200`) hay đã chặn đúng (`403`/`404`).
- **Data Layer & HTML**: Snapshot `window.adobeDataLayer` (MAIN world), `data-cmp-data-layer` từ DOM, Meta tags và HTML comments.

### 4. Clientlibs & DAM Assets
- Phân tích `/etc.clientlibs/`, `/etc/designs/`, `/libs/`, `/apps/`, hash `lc-*-lc`, minified, render-blocking, transfer size và duration.
- Quét `/content/dam/`, Core Image Adaptive Servlet (`.coreimg.*`) và Dynamic Media / Scene7.

## Cài đặt / Reload
1. Mở `chrome://extensions/` → bật **Developer mode**.
2. Chọn **Load unpacked** (hoặc bấm nút **Reload** nếu đã load trước đó) tại thư mục `aem-toolkit`.
3. Click biểu tượng **AEM Toolkit** để mở Side Panel.
