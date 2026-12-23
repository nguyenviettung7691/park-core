# Lái tự do

Không có bài học, không có kết quả, chỉ có bạn và chiếc xe. Lái tự do không mở khóa bài học và không ghi vào lịch sử.

## Bắt đầu một chuyến

Bạn chọn bản đồ, thời điểm, thời tiết và những gì xuất hiện trên đường ở mục {ui:setupLabel}, như [chương 3](03-main-menu.md) đã chỉ.

1. Chọn xong, nhấn {ui:freeDrive}.
2. Thắt dây, cài số và lái như trong bài học.
3. Muốn về chỗ xuất phát, nhấn {key:pause} rồi chọn {ui:resetPreview}.
4. Muốn đổi bản đồ, nhấn {key:pause}, chọn {ui:closePreview} rồi chọn lại.

## Người, xe và vật cản

Ba công tắc ở phần {ui:worldElementsLabel} quyết định trên đường có những gì. Muốn tập yên tĩnh, hãy tắt cả ba.

| Công tắc | Khi bật |
|---|---|
| {ui:worldPedestrians} | Có người đi lại ở mọi bản đồ |
| {ui:worldCars} | Có ô tô chạy, trừ {map:carpark} |
| {ui:worldObstacles} | Có thêm xe máy và xe đỗ, hoặc đá và cành cây ở công viên. Công tắc này không dùng được ở {map:garage} và {map:roadside} |

Người và xe cố tránh bạn, nhưng không phải lúc nào cũng kịp:

- Người đi bộ dừng chờ hoặc né khi xe bạn chạy tới, và đi vòng khi bạn đứng chắn lối.
- Ô tô phanh khi bạn ở phía trước. Nếu bạn chắn đường lâu, xe đó vòng qua hoặc quay lại.
- Trong mưa và sương mù, các ô tô đều chạy chậm lại.

## Sáu bản đồ

Mới bắt đầu, hãy chọn {map:garage}. Các hình ở những trang sau đều nhìn từ trên cao.

{map:garage}. Nền phẳng, rộng, có ô kẻ vạch và bốn cột. Hợp để tập lùi thẳng.

{shot:map-garage | Nơi này nằm trong nhà, không có mưa hay sương mù.}

{map:roadside}. Một đoạn đường có ô đỗ dọc theo lề. Hợp để tập đỗ song song.

{shot:map-roadside | Các ô đỗ kẻ vạch trắng, nằm sát lề đường.}

{map:alley}. Các ngõ nhỏ giữa hai dãy nhà. Hợp để tập lái chậm và canh gương ở khúc cua.

{shot:map-alley | Lối đi chỉ rộng hơn xe một chút.}

{map:two-way}. Phố có cửa hàng, vạch sang đường và xe đỗ sát lề. Hợp để tập đỗ khi có xe qua lại.

{shot:map-two-way | Xe đỗ và xe chạy cùng chia nhau mặt đường.}

{map:park}. Con đường vắng giữa bãi cỏ. Hợp để tập tấp vào chỗ đỗ ven đường.

{shot:map-park | Mỗi bên đường có một chỗ đỗ rải sỏi.}

{map:carpark}. Ba tầng nối với nhau bằng dốc. Hợp để tập lên dốc và rẽ vào ô xiên.

{shot:map-carpark | Tầng trên cùng của bãi đỗ. Hai tầng dưới có mái che.}

## Thời điểm

Thời điểm chỉ thay đổi ánh sáng, không thay đổi cách xe chạy.

- {time:daytime}, {time:noon} và {time:afternoon}: trời sáng, dễ nhìn nhất.
- {time:daybreak} và {time:sunset}: ánh sáng yếu hơn, các xe khác đã bật đèn.
- {time:night}: rất tối. Hãy nhấn {key:headlights} trước khi đi.

{shot:night | Ban đêm trong ngõ. Bạn chỉ thấy rõ phần đường trong vệt đèn pha.}

## Thời tiết

Mưa làm mặt đường trơn hơn, nên xe phanh dài hơn. Mưa và sương mù cũng che mất phía xa. Ở {map:garage} và các tầng có mái che của {map:carpark}, mặt đường luôn khô.

| Thời tiết | Độ bám của lốp | Phía xa bị che hẳn từ |
|---|---|---|
| {weather:clear}, {weather:cloudy} | Bình thường | Không bị che |
| {weather:fog} | Bình thường | 25 m |
| {weather:light-rain} | Còn 75% | 120 m |
| {weather:heavy-rain} | Còn 60% | 60 m |
| {weather:storm} | Còn 55% | 40 m |

{shot:fog | Sương mù trong ngõ. Cuối ngõ đã mờ hẳn.}

{shot:storm | Giông bão trong ngõ. Hãy bật cả đèn pha và gạt mưa.}

> Trời mưa, hãy phanh sớm hơn và đừng đánh lái gấp.

## Khi va chạm

Chuyến lái dừng ngay khi thân xe chạm người, xe khác hoặc vật cản. Lúc này bạn không lái tiếp từ chỗ cũ được.

{shot:contact | Xe vừa chạm đuôi một xe đang đỗ.}

1. Đọc thông báo để biết xe đã chạm vào gì: người, xe hay vật cản.
2. Nhấn {ui:resetPreview} để về chỗ xuất phát và lái lại.
3. Muốn đổi bản đồ hoặc nghỉ, nhấn {ui:closePreview}.
