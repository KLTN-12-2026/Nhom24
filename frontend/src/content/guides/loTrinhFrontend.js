export default {
  slug: 'lo-trinh-frontend',
  title: 'Lộ trình trở thành lập trình viên Frontend',
  summary: 'Học gì trước, học gì sau, và nên làm những dự án nào để có hồ sơ đủ sức ứng tuyển vị trí Frontend Developer.',
  tag: 'Lộ trình nghề',
  publishedAt: '2026-09-18',
  sections: [
    {
      heading: 'Frontend làm gì',
      body: [
        'Lập trình viên Frontend xây dựng phần người dùng nhìn thấy và thao tác: trang web, ứng dụng quản trị, biểu mẫu, bảng dữ liệu. Công việc không chỉ là dựng giao diện theo bản thiết kế, mà còn gồm kết nối dữ liệu từ API, xử lý trạng thái, đảm bảo trang tải nhanh, dùng được trên điện thoại và truy cập được với người dùng khuyết tật.',
        'Lộ trình dưới đây sắp xếp theo thứ tự nên học. Thời gian mỗi giai đoạn phụ thuộc vào quỹ thời gian của bạn, vì vậy bài viết chia theo kỹ năng thay vì theo số tuần.',
      ],
    },
    {
      heading: 'Giai đoạn 1: nền tảng web',
      body: [
        'Đừng nhảy ngay vào framework. Hãy nắm chắc ba thứ nền tảng:',
        {
          ul: [
            'HTML ngữ nghĩa: dùng đúng thẻ tiêu đề, danh sách, biểu mẫu, bảng. Đây là nền cho khả năng truy cập và SEO.',
            'CSS: mô hình hộp, Flexbox, Grid, đơn vị tương đối, media query để làm giao diện đáp ứng nhiều kích thước màn hình.',
            'JavaScript: biến, hàm, mảng và đối tượng, các phương thức mảng như map và filter, bất đồng bộ với Promise và async/await, thao tác DOM, module.',
          ],
        },
        'Bài tập phù hợp ở giai đoạn này là dựng lại giao diện một trang có thật (trang tin tức, trang giới thiệu sản phẩm) mà không dùng thư viện, và làm vài ứng dụng nhỏ như danh sách việc cần làm hay máy tính chi tiêu có lưu dữ liệu trong trình duyệt.',
      ],
    },
    {
      heading: 'Giai đoạn 2: công cụ làm việc',
      body: [
        'Git là bắt buộc: tạo nhánh, commit rõ ràng, gộp nhánh, xử lý xung đột, mở pull request. Hãy dùng Git cho mọi dự án của bạn ngay từ đầu. Bạn cũng cần quen với terminal, trình quản lý gói như npm, và công cụ đóng gói như Vite. Biết dùng công cụ dành cho nhà phát triển của trình duyệt để xem lỗi, theo dõi yêu cầu mạng và đo hiệu năng sẽ giúp bạn tự gỡ lỗi nhanh hơn rất nhiều.',
      ],
    },
    {
      heading: 'Giai đoạn 3: một framework, học cho sâu',
      body: [
        'Chọn một framework để học chắc, phổ biến nhất hiện nay trong các tin tuyển dụng là React, ngoài ra còn Vue và Angular. Điều quan trọng hơn tên framework là các khái niệm: chia giao diện thành thành phần, truyền dữ liệu qua props, quản lý trạng thái cục bộ, vòng đời và hiệu ứng phụ, định tuyến phía client, xử lý biểu mẫu.',
        'Sau đó học cách lấy dữ liệu từ API (fetch hoặc axios), xử lý các trạng thái đang tải, lỗi và rỗng, và một thư viện quản lý dữ liệu máy chủ như TanStack Query. Việc xử lý đủ ba trạng thái này phân biệt rõ một sản phẩm làm cẩn thận với một bản demo.',
      ],
    },
    {
      heading: 'Giai đoạn 4: chất lượng',
      body: [
        'Khi đã dựng được ứng dụng, hãy nâng chất lượng:',
        {
          ul: [
            'TypeScript để bắt lỗi kiểu dữ liệu sớm. Nhiều vị trí ghi đây là kỹ năng ưu tiên hoặc bắt buộc.',
            'Kiểm thử: kiểm thử đơn vị cho hàm logic, kiểm thử thành phần, và hiểu vì sao cần kiểm thử đầu cuối cho luồng quan trọng.',
            'Hiệu năng: tải chậm theo route, tối ưu ảnh, tránh render thừa.',
            'Khả năng truy cập: điều hướng bằng bàn phím, nhãn cho ô nhập, độ tương phản màu.',
            'Làm việc với thiết kế: đọc bản thiết kế, đặt câu hỏi khi có điểm chưa rõ, đề xuất điều chỉnh khi thiết kế khó triển khai.',
          ],
        },
      ],
    },
    {
      heading: 'Dự án nên có trong hồ sơ',
      body: [
        'Nhà tuyển dụng muốn thấy bạn hoàn thành được sản phẩm. Hai đến ba dự án hoàn chỉnh có giá trị hơn mười dự án dở dang. Gợi ý:',
        {
          ul: [
            'Một ứng dụng lấy dữ liệu từ API công khai, có tìm kiếm, lọc, phân trang và xử lý lỗi.',
            'Một ứng dụng có đăng nhập, danh sách và biểu mẫu thêm, sửa, xóa, dùng API tự dựng hoặc dịch vụ có sẵn.',
            'Một dự án nhóm hoặc đóng góp vào mã nguồn mở, dù chỉ là sửa tài liệu hay lỗi nhỏ, để chứng minh bạn làm việc được với mã của người khác.',
          ],
        },
        'Với mỗi dự án, viết README nêu mục tiêu, công nghệ, cách chạy, ảnh chụp màn hình và điều bạn học được. Triển khai bản chạy thử trên một dịch vụ lưu trữ miễn phí để người xem mở được ngay.',
      ],
    },
    {
      heading: 'Bước vào thị trường',
      body: [
        'Dùng bộ lọc kỹ năng trên trang Việc làm để xem các tin Frontend đang yêu cầu gì, rồi đối chiếu với những gì bạn đã học. Với vị trí thực tập hoặc fresher, nhà tuyển dụng thường coi trọng nền tảng, tinh thần học hỏi và dự án thật hơn là biết nhiều công cụ. Ứng tuyển đều đặn, ghi lại phản hồi sau mỗi buổi phỏng vấn và cập nhật lại hồ sơ. Việc học không dừng lại sau khi có việc, nhưng lộ trình trên đủ để bạn bắt đầu nói chuyện với nhà tuyển dụng một cách tự tin.',
      ],
    },
  ],
};
