# Cài đặt

Phần cài đặt giúp bạn ngồi đúng tầm mắt, hình chạy mượt và âm thanh vừa tai. Mọi thay đổi có hiệu lực ngay và được nhớ cho lần sau.

## Mở phần cài đặt

{ui:settingsTitle} có ba mục: {ui:viewTab}, {ui:audioTab} và {ui:inputTab}.

1. Trên màn hình chính, nhấn {ui:settingsTitle}. Khi đang lái, nhấn {key:pause} rồi chọn {ui:settingsTitle}.
2. Chọn mục cần đổi, rồi kéo xuống để thấy hết.

Khi đang lái, phần cài đặt mở ở bên trái, đúng chỗ của bảng tạm dừng. Hình lái vẫn hiện ở bên phải, nên bạn thấy ngay thay đổi của mình.

Riêng phần {ui:settingsGroupGraphics} chỉ đổi được khi bạn mở từ màn hình chính. Phần {ui:settingsGroupInput} ở mục {ui:inputTab} được hướng dẫn trong [chương 4](04-controls.md).

## {ui:settingsGroupView}

Phần này nằm ở mục {ui:viewTab}. Ghế đúng tầm thì bạn thấy rõ cả đường và gương.

{shot:settings-view | Góc nhìn và ghế lái khi chưa thay đổi gì.}

1. Kéo {ui:driverFov} sang phải để nhìn được rộng hơn. Mọi vật sẽ trông nhỏ và xa hơn.
2. Kéo {ui:seatForeAft} để lùi hoặc tiến ghế tối đa 10 cm. Kéo {ui:seatHeight} để nâng hoặc hạ ghế vài xăng-ti-mét.
3. Chưa ưng ý? Nhấn một nút đặt lại ở cuối phần này, như bảng dưới đây. Mỗi xe nhớ vị trí ghế và gương riêng.
4. Muốn tự chọn lúc đánh lái? Tắt {ui:steeringCues}. Thẻ bước sẽ thôi chỉ từng lần đánh lái như ở [chương 8](08-lessons.md).

| Nút | Đưa về như ban đầu |
|---|---|
| {ui:recenterView} | Hướng nhìn: thẳng về phía trước. Nút này chỉ có khi đang lái |
| {ui:resetMirrors} | Cả ba gương của xe |
| {ui:resetDriverFov} | {ui:driverFov} trong xe |
| {ui:resetSeat} | Ghế lái |

Nút mờ đi khi không có gì để đặt lại.

Khi đang lái, bạn chỉ chỉnh được ghế nếu xe đã dừng và ở số P hoặc đã kéo phanh tay. {ui:overheadView}, {ui:reversingCameraView}, {ui:trajectoryView} và gương có ở [chương 6](06-views.md).

## {ui:settingsGroupGraphics}

Kéo tiếp xuống trong mục {ui:viewTab} là tới phần này. Hình càng đẹp thì máy càng phải làm nhiều.

{shot:settings-graphics | Đồ họa ở mức cao nhất, cũng là mức có sẵn.}

1. Hình bị giật? Đổi {ui:graphicsPreset} sang {ui:graphicsPresetBalanced}.
2. Vẫn giật? Chọn {ui:graphicsPresetPerformance}. Hình sẽ mờ hơn nhưng chạy nhẹ nhất.

Ba mức này đổi cùng lúc cả năm ô bên dưới. Khi bạn đổi riêng một ô, mức đồ họa ghi là {ui:graphicsPresetCustom}.

Sau một lượt lái bị giật nhiều giây, bảng tạm dừng hoặc bảng kết quả có thể hỏi bạn giảm một mức. Nhấn {ui:graphicsOfferAccept} thì mức mới dùng từ lượt lái sau. Nhấn {ui:graphicsOfferDecline} thì Park-Core không hỏi lại. Mức đồ họa không bao giờ tự đổi.

## {ui:graphicsBenchmarkTitle}

Phần đo này cho biết máy bạn chạy cài đặt đồ họa hiện tại mượt đến đâu. Một lần nhấn đo lần lượt sáu tình huống, mỗi bản đồ một tình huống; tình huống cuối là một đêm giông bão. Cả phép đo mất khoảng hai phút.

1. Trên màn hình chính, mở {ui:settingsTitle}. Ở cuối phần {ui:settingsGroupGraphics}, nhấn {ui:graphicsBenchmarkTitle}.
2. Nhấn {ui:benchmarkAutofill} để Park-Core điền thông tin máy giúp bạn. Các ô này có thể để trống.
3. Kéo xuống và nhấn nút đo cả sáu tình huống, rồi đừng chạm chuột, phím hay tay lái. Thanh ở trên cùng cho biết đang đo tình huống thứ mấy và còn khoảng bao lâu. Muốn dừng, nhấn {key:pause}.
4. Nếu bạn lỡ chạm chuột hoặc phím, phép đo dừng ở tình huống đó. Nhấn nút đo lại để đo lại tình huống đó và đo tiếp. Kết quả đã đo vẫn được giữ.
5. Đọc kết quả và gợi ý. Park-Core không tự đổi cài đặt, bạn tự chọn mức phù hợp ở trên.

Nút {ui:benchmarkAutofill} đọc những gì trình duyệt cho biết và đo tần số quét của màn hình. Trình duyệt không cho biết tên CPU và phiên bản driver: bạn nhập một lần, lần sau nút này điền lại giúp bạn. Nút không thay những gì bạn đã nhập. Thông tin máy chỉ được nhớ trong trình duyệt này và không gửi đi đâu.

Màn hình nhanh hơn 60 Hz cũng đo được, và mục tiêu vẫn như vậy. Mỗi kết quả khi đó còn cho biết bao nhiêu phần trăm khung hình kịp màn hình của bạn. Màn hình càng nhanh, máy càng phải vẽ nhiều, nên đừng so kết quả của hai màn hình khác tần số.

## {ui:settingsGroupAudio}

Phần này nằm ở mục {ui:audioTab}. Tiếng bíp của cảm biến và tiếng xe có thanh kéo riêng.

{shot:settings-audio | Âm thanh và rung khi chưa thay đổi gì.}

1. Kéo {ui:masterVolume} để chỉnh mọi âm thanh cùng lúc.
2. Kéo {ui:drivingSoundsVolume} nếu tiếng động cơ át tiếng bíp. Thanh này không làm nhỏ tiếng bíp.
3. Bật {ui:muteAll} khi cần yên lặng. Khi đang lái, phím {key:sound} cũng làm việc này.
4. Dùng tay cầm? Bật hoặc tắt {ui:controllerRumble}, rồi kéo {ui:rumbleIntensity} cho vừa tay. Một số vô lăng không rung được.
