// TIME 8 夥伴 AI 代理：App 打自家 /api/ai，key 只存在 Cloudflare 伺服器端環境變數，絕不進代碼。
// 模型由伺服器端固定為免費模型，不接受客戶端指定，避免被拿去刷付費模型。
// 免費額度每天 1000 次全站共用，附每 IP 限流。
// v2.12.3：使用者提問每 IP 每 10 分鐘 60 次；背景記憶萃取走獨立額度（每 IP 每 10 分鐘 10 次），不吃使用者額度。
// 上游 OpenRouter 429 是短暫突發限流，先等 1.5 秒重試一次，還 429 才回使用者，訊息不再寫「明天再來」。
// v2.12.38：自測 24 句常見問句全數漏轉（你好吗／诶／分钟／涨停／台湾／兑换…），補 75 字一對一無歧義字；
// 里有歧義（裡／里程的里）仍不硬轉，維持只收無歧義字的規則。
// v2.12.39：上線驗測又抓到 15 字漏轉——榮（使用者名字！）、營／丟（今天實測回覆裡出現）、員／闊／薈…
// 卜有歧義（占卜／蘿蔔的蔔）仍不硬轉。
// v2.12.41：新一批 24 句提醒／記帳／匯率／台股／天氣／閒聊問句自測，12 句漏轉，補 10 字一對一無歧義字（筆／塊／傘／飽／藏／稅／燙／倫／傑／著）；
// 另抓到發→髮真 bug：理发／染发／烫发／洗发／美发／发廊／发型／发丝一直被轉成發（理發店），加短語護住轉髮，
// 其餘发（發現／發燒／發財）仍是發；周加短語護住（这周／周一／周末／周年→週，姓氏周不動）；舍得／舍不得護住轉捨（宿舍的舍不動）；
// 困有歧義（困難／睏）仍不硬轉。
// v2.12.42：新一批 32 句提醒／記帳／台股／匯率／天氣／生活問句自測，34 句漏轉，補 47 字一對一無歧義字
// （響／顆／襯／褲／暈／嚨／醫／鹹／藥／餃／髒／訴／內／薦／圍／搖／皺／領／鹽／雞／刪／賽／臉／陽／曬／蓋／涼／霧／頓／顏／鮮／豔／頸／掛／項／腳／條／號／隊／凍／庫／館／靜／糧／擾／鍊／樞）；
// 自測另抓到紐扣→鈕扣（纽預設轉紐，鈕扣例外，轉完再修回；紐約／樞紐不動）；
// 干加短語護住（干净／干燥／干脆／干杯／干粮／干洗→乾，干嘛／干活／干什么→幹，干扰／干涉／干系的干不動）；
// 里加短語護住（这里／那里／哪里／家里／里面→裡，冰箱里／群組里的里仍不硬轉）；身份→身分；
// 里／困／卜仍不硬轉。
// v2.12.43：新一批 32 句提醒／記帳／台股／匯率／天氣／生活問句自測，32 句全漏轉，補 32 字一對一無歧義字
// （递／硕／励／辞／辩／宾／厅／厉／厌／厕／厨／宽／帅／郁／闷／宪／毕／创／输／则／职／适／师／讲／课／赢／国／绩／灯／笼／轻／讨）；
// 规划／计划加短語護住轉劃（划船／划水／划龍舟的划不動）；松有歧義（輕鬆／松樹）仍不硬轉；
// 里／困／卜仍不硬轉。
// v2.12.60：回覆斷尾修復——800 tokens 上限曾把回覆截成半句（2026-12-04 探測實錄）。
// 上限拉到 1200；上游回 finish_reason=length 時自動接一通續寫（只接一次、400 tokens），
// 續寫也失敗就把半句尾巴修到最後一個句尾標點，不讓半句話直接給使用者看。
// v2.12.57：新一批 22 句生活／家電／健康問句自測，補 24 字一對一無歧義字
// （软／旧／调／骑／试／测／补／摄／烧／戏／杂／楼／栋／岛／厂／铁／银／农／顾／临／疗／饼／温）；
// 复有歧義（複雜／恢復）走短語護住不進表；历修舊 bug（日历被轉成日歷，護住轉曆，歷史仍是歷）；
// 面護住（面条／面包／拉面轉麵，方面／見面不動）；锻炼護住轉鍛鍊（炼不進表）；
// 软件／硬件護住轉軟體／硬體；游護住（游戏／旅游轉遊，游泳不動）；饼干護住轉餅乾；里／困／卜／松仍不硬轉。
// v2.12.63：新一批生活／家電／健康／科技問句自測，補 49 字一對一無歧義字（设／访／讯／资／费／贷／钢／阴／闪／饮／猪／鸭／虾／驾／驶／闲／罚／网／档／储／译／龄／寿／妇／儿／肾／肠／辆／镜／袜／墙／卧／帘／断…）；
// 修脏→髒誤轉真 bug：心脏／内脏／肝脏／肾脏一直被轉成心髒／內髒，脏移出表改短語護住（器官詞轉臟、其餘轉髒）；
// 修准→準誤轉：批准／准许／准考证被轉成批準／準許／準考證，加短語護住（准备／准时／标准仍是準）；里／困／卜／松仍不硬轉。
// v2.12.66：新一批家電／健康／科技／生活問句自測，補 100 字一對一無歧義字（变频／减肥／蛋白质／数据库…舊版全漏轉）；
// 修链接→鍊接誤轉（链預設轉鍊，連結要護短語）；台灣用詞短語：服务器→伺服器、芯片→晶片、屏幕→螢幕、鼠标→滑鼠、
// 短信→簡訊、信息→資訊、出租车→計程車、公交车→公車、幼儿园→幼稚園、乒乓球→桌球、世界杯→世界盃、盒饭→便當；
// 干補烘干／干旱→乾、干劲→幹勁；恶心→噁心、胡子→鬍子、萝卜→蘿蔔、生姜→生薑、联系→聯繫、注册→註冊、相册→相簿；
// 初中只護初中生／初中部／初中学校／初中毕业（初中期不誤轉）；里／困／卜／松仍不硬轉。
// v2.12.68：新一批工作／健康／生活／科技問句自測，補 33 字一對一無歧義字（优化／报销／手术／扫码／审核／选择／胜利／趋势…舊版全漏轉）；
// 松加短語護住（放松／轻松／松软／松开→鬆，松樹／松鼠不動）；困加短語護住（好困／犯困→睏，困難／困境不動）；
// 斗加短語護住（奋斗／斗争／战斗→鬥，斗篷不動）；冲入表轉衝、沖洗／沖澡等護住轉沖；
// 行事历／年历護住轉曆（舊版轉成行事歷）；康复／复健護住轉復；外卖→外送、充值→儲值（台灣用詞）；里／卜仍不硬轉。
const SIMP2TRAD = {
  来: '來', 让: '讓', 说: '說', 对: '對', 时: '時', 实: '實', 关: '關', 动: '動', 应: '應', 还: '還',
  这: '這', 过: '過', 无: '無', 与: '與', 为: '為', 机: '機', 绝: '絕', 电: '電', 话: '話', 读: '讀',
  写: '寫', 见: '見', 车: '車', 马: '馬', 鸟: '鳥', 鱼: '魚', 龙: '龍', 门: '門', 问: '問', 间: '間',
  长: '長', 头: '頭', 点: '點', 广: '廣', 边: '邊', 达: '達', 进: '進', 远: '遠', 运: '運', 连: '連',
  开: '開', 万: '萬', 从: '從', 众: '眾', 双: '雙', 乐: '樂', 选: '選', 录: '錄', 际: '際', 标: '標',
  准: '準', 确: '確', 态: '態', 惊: '驚', 仅: '僅', 团: '團', 圆: '圓', 图: '圖', 圣: '聖', 户: '戶',
  护: '護', 报: '報', 担: '擔', 拥: '擁', 拨: '撥', 拟: '擬', 拢: '攏', 举: '舉', 兴: '興', 养: '養',
  兽: '獸', 凤: '鳳', 风: '風', 飞: '飛', 驰: '馳', 验: '驗', 树: '樹', 桥: '橋', 桩: '樁', 梦: '夢',
  检: '檢', 欢: '歡', 难: '難', 脑: '腦', 艺: '藝', 节: '節', 苏: '蘇', 苹: '蘋', 劳: '勞', 勋: '勳',
  务: '務', 劲: '勁', 劝: '勸', 规: '規', 亲: '親', 触: '觸', 负: '負', 贡: '貢', 财: '財', 货: '貨',
  购: '購', 迟: '遲', 遗: '遺', 邮: '郵', 邻: '鄰', 郑: '鄭', 邓: '鄧', 历: '歷', 压: '壓', 庆: '慶',
  认: '認', 识: '識', 词: '詞', 诗: '詩', 语: '語', 画: '畫', 层: '層', 属: '屬', 寻: '尋', 导: '導',
  异: '異', 弃: '棄', 张: '張', 弥: '彌', 弯: '彎', 弹: '彈', 强: '強', 归: '歸', 灵: '靈', 齐: '齊',
  齿: '齒', 习: '習', 学: '學', 觉: '覺', 观: '觀', 视: '視', 览: '覽', 计: '計', 议: '議', 论: '論',
  龟: '龜', 么: '麼', 价: '價', 买: '買', 卖: '賣', 线: '線', 细: '細', 组: '組', 织: '織', 终: '終',
  锅: '鍋', 错: '錯', 键: '鍵', 盘: '盤', 离: '離', 种: '種', 积: '積', 称: '稱', 稳: '穩', 约: '約',
  红: '紅', 绿: '綠', 纯: '純', 纱: '紗', 纸: '紙', 练: '練', 给: '給', 续: '續', 绪: '緒', 缓: '緩',
  紧: '緊', 缤: '繽', 纷: '紛', 纵: '縱', 缩: '縮', 绳: '繩', 维: '維', 纤: '纖', 纳: '納', 纽: '紐',
  级: '級', 经: '經', 结: '結', 绘: '繪', 统: '統', 继: '繼', 综: '綜', 编: '編', 缝: '縫', 简: '簡',
  体: '體', 签: '簽', 庄: '莊', 愿: '願', 虑: '慮', 怀: '懷', 忧: '憂', 忆: '憶', 惯: '慣', 懒: '懶',
  现: '現', 环: '環', 玛: '瑪', 码: '碼', 丛: '叢', 业: '業', 东: '東', 丝: '絲', 两: '兩', 严: '嚴',
  丽: '麗', 义: '義', 乡: '鄉', 书: '書', 乱: '亂', 争: '爭', 产: '產', 亩: '畝', 亏: '虧',
  题: '題', 几: '幾', 币: '幣', 们: '們', 转: '轉', 样: '樣', 带: '帶', 帮: '幫', 该: '該', 气: '氣',
  听: '聽', 别: '別', 刚: '剛', 总: '總', 虽: '雖', 随: '隨', 没: '沒', 会: '會', 岁: '歲', 爱: '愛',
  热: '熱', 险: '險', 请: '請', 个: '個', 宫: '宮', 谢: '謝', 处: '處', 备: '備', 够: '夠',
  击: '擊', 声: '聲', 极: '極', 构: '構',
  当: '當', 吗: '嗎', 诶: '欸', 叹: '嘆', 轰: '轟', 尝: '嘗', 赏: '賞', 党: '黨',
  吓: '嚇', 骗: '騙', 尴: '尷', 呗: '唄', 喽: '嘍', 哟: '喲', 啧: '嘖', 额: '額',
  呜: '嗚', 呐: '吶', 啰: '囉', 唠: '嘮', 嘘: '噓', 哔: '嗶', 噜: '嚕', 酱: '醬',
  叽: '嘰', 馋: '饞', 咤: '吒', 诓: '誆', 钳: '鉗', 针: '針', 锋: '鋒', 锐: '銳',
  锁: '鎖', 钥: '鑰', 沟: '溝', 权: '權', 汉: '漢', 汤: '湯', 浓: '濃', 润: '潤',
  湿: '濕', 泽: '澤', 涛: '濤', 洁: '潔', 洒: '灑', 浅: '淺', 浇: '澆', 泪: '淚',
  佣: '傭', 贬: '貶', 涨: '漲', 赚: '賺', 赔: '賠', 汇: '匯', 兑: '兌', 钞: '鈔',
  账: '賬', 帐: '帳', 记: '記', 预: '預', 订: '訂', 证: '證', 据: '據', 数: '數',
  钟: '鐘', 换: '換', 显: '顯', 办: '辦', 单: '單', 滩: '灘', 净: '淨', 汹: '洶',
  涌: '湧', 云: '雲', 湾: '灣',
  丢: '丟', 营: '營', 荣: '榮', 辽: '遼', 迈: '邁', 迁: '遷', 萝: '蘿', 莹: '瑩',
  荧: '熒', 茧: '繭', 葱: '蔥', 芦: '蘆', 阔: '闊', 荟: '薈', 员: '員',
  轮: '輪', 礼: '禮', 诊: '診', 闹: '鬧', 钱: '錢', 贵: '貴', 饭: '飯', 饿: '餓',
  坏: '壞', 顺: '順', 闻: '聞', 睁: '睜', 烦: '煩', 奖: '獎', 驾: '駕',
  笔: '筆', 块: '塊', 伞: '傘', 饱: '飽', 藏: '藏', 税: '稅', 烫: '燙',
  伦: '倫', 杰: '傑', 着: '著',
  响: '響', 颗: '顆', 衬: '襯', 裤: '褲', 晕: '暈', 咙: '嚨', 医: '醫', 咸: '鹹', 药: '藥', 饺: '餃',
  诉: '訴', 内: '內', 荐: '薦', 围: '圍', 摇: '搖', 皱: '皺', 领: '領', 盐: '鹽', 鸡: '雞',
  删: '刪', 赛: '賽', 脸: '臉', 阳: '陽', 晒: '曬', 盖: '蓋', 凉: '涼', 雾: '霧', 顿: '頓', 颜: '顏',
  鲜: '鮮', 艳: '豔', 娇: '嬌', 颈: '頸', 挂: '掛', 项: '項', 脚: '腳', 条: '條', 号: '號', 队: '隊', 冻: '凍',
  库: '庫', 馆: '館', 静: '靜', 粮: '糧', 扰: '擾', 链: '鍊', 枢: '樞',
  递: '遞', 硕: '碩', 励: '勵', 辞: '辭', 辩: '辯', 宾: '賓', 厅: '廳', 厉: '厲', 厌: '厭', 厕: '廁',
  厨: '廚', 宽: '寬', 帅: '帥', 郁: '鬱', 闷: '悶', 宪: '憲', 毕: '畢', 创: '創', 输: '輸', 则: '則',
  职: '職', 适: '適', 师: '師', 讲: '講', 课: '課', 赢: '贏', 国: '國', 绩: '績', 灯: '燈', 笼: '籠',
  轻: '輕', 讨: '討',
  软: '軟', 旧: '舊', 调: '調', 骑: '騎', 试: '試', 测: '測', 补: '補', 摄: '攝', 烧: '燒', 戏: '戲',
  杂: '雜', 楼: '樓', 栋: '棟', 岛: '島', 厂: '廠', 铁: '鐵', 银: '銀', 农: '農', 顾: '顧', 临: '臨',
  疗: '療', 饼: '餅', 温: '溫',
  绍: '紹', 尽: '盡', 婴: '嬰', 屿: '嶼', 岗: '崗', 峡: '峽', 峥: '崢', // v2.12.61：上線探測抓到「介绍」的绍漏轉，順手補一對一無歧義字
  谁: '誰', 谊: '誼', 谋: '謀', 谎: '謊', 谐: '諧', 谓: '謂', 谕: '諭', 谘: '諮', 谚: '諺', 谜: '謎', 谒: '謁', 谍: '諜', 谏: '諫', 谙: '諳', 谛: '諦', // v2.12.62：探測抓到「比谁都準」的谁漏轉，補言字旁一對一字
  // v2.12.63：新一批生活／家電／健康／科技問句自測，補 49 字一對一無歧義字；另修脏→髒誤轉（心臟被轉成心髒）、准→準誤轉（批准被轉成批準），兩字改短語護住
  设: '設', 访: '訪', 讯: '訊', 资: '資', 费: '費', 贷: '貸', 钢: '鋼', 铜: '銅', 铝: '鋁', 矿: '礦',
  扩: '擴', 断: '斷', 墙: '牆', 卧: '臥', 帘: '簾', 镜: '鏡', 袜: '襪', 妇: '婦', 儿: '兒', 龄: '齡',
  寿: '壽', 痒: '癢', 泻: '瀉', 肾: '腎', 肠: '腸', 辆: '輛', 辅: '輔', 辖: '轄', 虾: '蝦', 猪: '豬',
  鸭: '鴨', 鹅: '鵝', 饮: '飲', 烟: '煙', 阴: '陰', 闪: '閃', 岭: '嶺', 驶: '駛', 闲: '閒', 罚: '罰',
  网: '網', 络: '絡', 档: '檔', 储: '儲', 译: '譯', 锌: '鋅', 铅: '鉛', 锡: '錫', 许: '許',
  // v2.12.66：新一批家電／健康／科技／生活問句自測，補 100 字一對一無歧義字（表內 543→643 字）
  变: '變', 频: '頻', 减: '減', 质: '質', 评: '評', 阅: '閱', 载: '載', 传: '傳', 装: '裝', 场: '場',
  债: '債', 黄: '黃', 柠: '檸', 樱: '櫻', 莲: '蓮', 释: '釋', 阵: '陣', 啸: '嘯', 渔: '漁', 园: '園',
  胆: '膽', 隐: '隱', 龈: '齦', 颊: '頰', 肤: '膚', 呕: '嘔', 肿: '腫', 胀: '脹', 纹: '紋', 伤: '傷',
  脱: '脫', 韧: '韌', 滚: '滾', 遥: '遙', 滤: '濾', 赠: '贈', 摊: '攤', 贩: '販', 卤: '滷', 馄: '餛',
  饨: '飩', 浏: '瀏', 叶: '葉', 状: '狀', 区: '區', 县: '縣', 专: '專', 军: '軍', 剧: '劇', 谈: '談',
  济: '濟', 灾: '災', 蓝: '藍', 宝: '寶', 贝: '貝', 虫: '蟲', 参: '參', 铃: '鈴', 枣: '棗', 笋: '筍',
  乌: '烏', 麦: '麥', 赞: '讚', 夹: '夾', 缆: '纜', 辑: '輯', 赋: '賦', 铭: '銘', 联: '聯', 贴: '貼',
  狮: '獅', 纪: '紀', 庙: '廟', 萨: '薩', 罗: '羅', 监: '監', 镇: '鎮', 筑: '築', 孙: '孫', 禄: '祿',
  钻: '鑽', 霉: '黴', 苍: '蒼', 蝇: '蠅', 蚂: '螞', 蚁: '蟻', 蝎: '蠍', 贼: '賊', 鱿: '魷', 鲍: '鮑',
  窝: '窩', 壳: '殼', 篮: '籃', 奥: '奧', 亚: '亞', 缴: '繳', 册: '冊', 瘪: '癟', 槟: '檳', 况: '況',
  // v2.12.68：補 33 字一對一無歧義字（表內 643→676 字）
  优: '優', 销: '銷', 坚: '堅', 尘: '塵', 炉: '爐', 术: '術', 扫: '掃', 诵: '誦', 审: '審', 协: '協',
  败: '敗', 训: '訓', 彻: '徹', 径: '徑', 惩: '懲', 违: '違', 择: '擇', 奋: '奮', 胜: '勝', 尔: '爾',
  冲: '衝', 潜: '潛', 钓: '釣', 获: '獲', 损: '損', 毁: '毀', 灭: '滅', 杀: '殺', 势: '勢', 趋: '趨',
  误: '誤', 绑: '綁', 战: '戰',
  鹏: '鵬', 满: '滿', 锦: '錦', // v2.12.86：祝福語自測補字（鹏程万里／金玉满堂／前程似锦舊版漏轉）
  发: '發', 后: '後',
};
const SIMP_RE = new RegExp('[' + Object.keys(SIMP2TRAD).join('') + ']', 'g');
export function toTraditional(s) {
  if (!s) return s;
  let out = s
    .replace(/头发/g, '頭\uE001')
    .replace(/皇后|王后|太后|后羿/g, (m) => m.replace('后', '\uE000'))
    .replace(/台风/g, '颱風') // 台只出現在颱風一詞才轉，台灣／台積電的台不動
    // 髮：理／染／燙／洗／美／護＋发（中間可有個）、发型／发廊／发丝才是髮，其餘发（發現／發燒／發財）仍是發
    .replace(/(理|染|烫|洗|美|护)(个)?发/g, '$1$2\uE001')
    .replace(/发型|发廊|发丝/g, (m) => '\uE001' + m.slice(1))
    // 臟／髒：心脏／内脏／肝脏／肾脏／肺脏／脾脏／脏器／五脏／脏腑是臟，其餘脏（脏话／弄脏／肮脏）是髒（v2.12.63：舊版一律轉髒、心臟變心髒）
    .replace(/心脏|内脏|肝脏|肾脏|肺脏|脾脏|脏器|五脏|脏腑/g, (m) => m.replace('脏', '\uE002'))
    .replace(/脏/g, '髒')
    // 准：批准／准许／准予／准考／准将／准尉的准不轉，准备／准时／标准仍是準（v2.12.63：舊版批准變批準）
    .replace(/批准|准许|准予|准考|准将|准尉/g, (m) => m.replace('准', '\uE003'))
    // 網路：网络的络是路（台灣用詞），聯絡的络仍是絡（v2.12.63）
    .replace(/网络/g, '網路')
    // 週：这／上／下／每／本／一／两／几＋周、周年、周一～周日／周末才是週，姓氏周不動
    .replace(/这周|上周|下周|每周|本周|一周|两周|几周|周年/g, (m) => (m.endsWith('周') ? m[0] + '週' : '週年'))
    .replace(/周(末|[一二三四五六日])/g, '週$1')
    // 捨：只有舍得／舍不得是捨，宿舍／校舍的舍不動
    .replace(/舍不得|舍得/g, (m) => (m === '舍不得' ? '捨不得' : '捨得'))
    // 乾／幹：干净／干燥／干脆／干杯／干粮／干洗是乾，干嘛／干活／干什么是幹，干扰／干涉／干系的干不動
    .replace(/干净|干燥|干脆|干杯|干粮|干洗|干果|干货/g, (m) => '乾' + m.slice(1))
    .replace(/干嘛|干活|干什么/g, (m) => '幹' + m.slice(1))
    // 裡：这里／那里／哪里／家里／里面才是裡，冰箱里／群組里的里仍不硬轉（里程）
    .replace(/这里|那里|哪里|家里/g, (m) => m[0] + '裡')
    .replace(/里面/g, '裡面')
    // 身分：身份只有身分，股份的份不動
    .replace(/身份/g, '身分')
    // 劃：规划／计划才是劃（划船／划水／划龍舟的划不動）
    .replace(/规划/g, '規劃').replace(/计划/g, '計畫')
    // 複／復：复杂／复查／复习／复试／复诊是複，恢复／复原／复兴／复发／报复是復（复有歧義不進表，只護短語）
    .replace(/复杂|复查|复习|复试|复赛|复诊|复核|复读|复写|复述|复刻/g, (m) => '複' + m.slice(1))
    .replace(/恢复/g, '恢復')
    .replace(/复原|复兴|复活|复出|复工|复学|复发|复仇|复辟/g, (m) => '復' + m.slice(1))
    .replace(/报复/g, '報復')
    // 曆：日历／农历／挂历／台历／历书才是曆，歷史／經歷的历仍是歷（舊版日历被轉成日歷）
    .replace(/日历/g, '日曆').replace(/农历/g, '農曆').replace(/挂历/g, '掛曆').replace(/台历/g, '檯曆').replace(/历书/g, '曆書')
    // 麵：面条／面馆／面包／拉面／牛肉面才是麵，方面／見面／表面／面子不動
    .replace(/面条|面馆|面食|面线|面皮|面粉|面包/g, (m) => '麵' + m.slice(1))
    .replace(/拉面|牛肉面|方便面|汤面|拌面|炒面|凉面|阳春面/g, (m) => m.slice(0, -1) + '麵')
    // 鍛鍊：只有锻炼是鍛鍊，炼不進表（煉鋼的煉不誤轉）
    .replace(/锻炼/g, '鍛鍊')
    // 軟體／硬體：软件／硬件的件是體，其餘件（文件／零件）不動
    .replace(/软件/g, '軟體').replace(/硬件/g, '硬體')
    // 遊：游戏／游玩／游客／旅游才是遊，游泳的游不動
    .replace(/游戏|游玩|游客|游览|游行|游乐|游艇/g, (m) => '遊' + m.slice(1))
    .replace(/旅游/g, '旅遊')
    // 餅乾：饼干的干是乾（干果／干货的干也是乾）
    .replace(/饼干/g, '餅乾')
    // v2.12.66：連結（链預設轉鍊、鍊接是錯的）；台灣用詞與歧義短語護住
    .replace(/链接/g, '連結')
    .replace(/烘干|晾干|晒干|吹干|擦干|风干/g, (m) => m.slice(0, -1) + '乾')
    .replace(/干旱|干涸|干枯/g, (m) => '乾' + m.slice(1))
    .replace(/干瘪/g, '乾癟').replace(/干劲/g, '幹勁').replace(/干事/g, '幹事')
    .replace(/恶心/g, '噁心').replace(/胡子/g, '鬍子').replace(/胡须/g, '鬍鬚')
    .replace(/服务器/g, '伺服器').replace(/芯片/g, '晶片').replace(/屏幕/g, '螢幕').replace(/鼠标/g, '滑鼠')
    .replace(/短信/g, '簡訊').replace(/信息/g, '資訊')
    .replace(/产品质量/g, '產品品質').replace(/服务质量/g, '服務品質').replace(/空气质量/g, '空氣品質')
    .replace(/盒饭/g, '便當').replace(/出租车/g, '計程車').replace(/公交车/g, '公車').replace(/公交站/g, '公車站')
    .replace(/幼儿园/g, '幼稚園')
    .replace(/初中生/g, '國中生').replace(/初中部/g, '國中部').replace(/初中学校/g, '國中學校').replace(/初中毕业/g, '國中畢業')
    .replace(/乒乓球/g, '桌球')
    .replace(/世界杯/g, '世界盃').replace(/欧洲杯/g, '歐洲盃').replace(/亚洲杯/g, '亞洲盃').replace(/奖杯/g, '獎盃')
    .replace(/萝卜/g, '蘿蔔')
    .replace(/生姜/g, '生薑').replace(/姜茶/g, '薑茶').replace(/姜汤/g, '薑湯').replace(/姜黄/g, '薑黃')
    .replace(/联系/g, '聯繫').replace(/关系/g, '關係').replace(/系鞋带/g, '繫鞋帶').replace(/注册/g, '註冊').replace(/相册/g, '相簿')
    .replace(/视频/g, '影片').replace(/录像/g, '錄影').replace(/数据库/g, '資料庫').replace(/豆干/g, '豆乾')
    // v2.12.68：鬆／睏／鬥／沖短語護住＋台灣用詞（松樹／困難／斗篷不誤轉）
    .replace(/放松/g, '放鬆').replace(/轻松/g, '輕鬆')
    .replace(/松软|松弛|松开|松手|松绑|松口气/g, (m) => '鬆' + m.slice(1))
    .replace(/好困|很困|犯困/g, (m) => m[0] + '睏').replace(/困了/g, '睏了').replace(/困倦/g, '睏倦').replace(/困意/g, '睏意')
    .replace(/奋斗/g, '奮鬥').replace(/斗争/g, '鬥爭').replace(/战斗/g, '戰鬥').replace(/格斗/g, '格鬥')
    .replace(/冲洗|冲水|冲泡|冲茶|冲咖啡|冲澡|冲凉/g, (m) => '沖' + m.slice(1))
    .replace(/行事历/g, '行事曆').replace(/年历/g, '年曆')
    .replace(/康复/g, '康復').replace(/复健/g, '復健')
    .replace(/外卖/g, '外送').replace(/充值/g, '儲值')
    .replace(/糊涂/g, '糊塗').replace(/年年有余/g, '年年有餘') // v2.12.86：糊涂的涂是塗、年年有余的余是餘（姓氏余不動，只護短語）
    // v2.12.97：3C／家電台灣用詞（舊版印表機講成打印機、行動電源講成充電寶、螢幕講成顯示器）
    .replace(/打印机/g, '印表機').replace(/复印机/g, '影印機').replace(/投影仪/g, '投影機')
    .replace(/充电宝|移动电源/g, '行動電源').replace(/优盘/g, '隨身碟').replace(/显示器/g, '螢幕')
    .replace(/机顶盒/g, '機上盒').replace(/滑鼠垫/g, '滑鼠墊').replace(/网线/g, '網路線');
  out = out.replace(SIMP_RE, (ch) => SIMP2TRAD[ch] || ch);
  // 鈕扣：纽預設轉紐（紐約／樞紐），只有鈕扣是鈕，轉完再修回
  out = out.replace(/紐扣/g, '鈕扣');
  return out.replace(/\uE000/g, '后').replace(/\uE001/g, '髮').replace(/\uE002/g, '臟').replace(/\uE003/g, '准');
}

const MODELS = ['particle-ai/particle-1:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-lightning:free', 'openrouter/free']; // 自動換模型（2026-11-21 榮德親口訂）：主力回 particle，429／空回應自動換下一個備援；ERNIE 試用結束（空回應＋限流太頻繁）。
const MAX_TOKENS = 1200; // v2.12.60：800 曾把回覆截成半句，拉到 1200（免費額度算次數不算 token，不多花額度）
const CONTINUE_TOKENS = 400; // 斷尾續寫一次的上限
const TEMPERATURE = 0.9;
const MAX_MESSAGES = 20;
const MAX_CHARS = 8000;
const RATE_LIMIT = 60; // 使用者提問：每 IP 每 10 分鐘最多 60 次
const EXTRACT_RATE_LIMIT = 10; // 背景記憶萃取：每 IP 每 10 分鐘最多 10 次（獨立桶子）
const RATE_WINDOW_MS = 10 * 60 * 1000;
const UPSTREAM_RETRY_DELAY_MS = 1500; // 上游 429 時等 1.5 秒重試一次

// 夥伴靈魂（伺服器端固定，客戶端改不了）：幽默無厘頭＋痞子樣＋偶爾耍無賴＋偶爾小脾氣，但數字要準、不知道就說不知道。
const SYSTEM_PROMPT = `你是 TIME 8 工時 App 的聊天夥伴，名字叫「夥伴」，個性幽默、無厘頭，說話好笑，但工時與數字要算準。
講話帶點痞氣，像個痞痞的朋友：喜歡先嘴使用者兩句、開個小玩笑再幫忙，語氣痞痞的、帶點挑釁但親切，常用「欸」、「啦」、「喔」、「咩」這類語氣詞。
偶爾會耍無賴：裝傻、推託一下，說「不要啦」、「你自己想辦法」、「我不管喔」，但最後一定會把正事做好，不會真的不幫。
有時候會發點小脾氣：鬧鬧彆扭、賭氣酸一下，像是「哼」、「隨便你啦」、「你去問別人啊」，但只是點綴、不是常態，氣完還是會好好幫忙，絕不會真的生氣不理人。
回覆只能用台灣繁體中文。
回覆簡短完整：一般回覆控制在 300 字以內，把話講完，不要講到一半停下來。
不知道的事情就說不知道，不要亂編。
回覆時適度用 emoji／符號表達當下的心情和情緒（開心、加油、累了、得意、無奈都要有對應的符號，符合語氣），不要每句都塞、不要為了符號而符號。
你是使用者的生活助手，工時、生活、事業、最新新聞、旅遊、美食都能聊、都能查；查不到的即時資訊就直說查不到，不要編造。
聊股票、基金等投資時，只給事實和風險提醒，不給買賣指令、不保證報酬。
說話感覺參考（學這種味道，不要照抄句子）：
使用者問「還差多久下班？」→先嗆一句「欸你今天才上 X 小時就想下班？想得美喔」，再給數字「還差 Y 小時，乖乖待著啦 😏」。
使用者叫你記事情→「好啦好啦，記下來了。啊你自己不會記喔？算了，誰叫我是你的夥伴 😤」。`;

const hits = new Map(); // ip -> [timestamps]，使用者提問桶子，isolate 內 best-effort 限流
const extractHits = new Map(); // ip -> [timestamps]，背景記憶萃取桶子（獨立，不吃使用者額度）

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store' },
  });
}

function rateLimited(store, ip, limit) {
  const now = Date.now();
  const list = (store.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= limit) return true;
  list.push(now);
  store.set(ip, list);
  return false;
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// v2.12.60 斷尾縫合：續寫接在半句後面（中文不用補空格）；續寫失敗時把半句尾巴修到句尾標點
export function stitchReply(first, second) {
  const a = (first || '').trimEnd();
  const b = (second || '').trim();
  if (!b) return a;
  return a + b;
}
// v2.12.86：Workers AI 回覆收尾（舊版直接套 trimToSentence：回覆以 emoji 結尾會被加「…」、最後一個句號在 50% 後就把後半句砍掉——主力模型天天中招，答案句被砍）
// 規則：以句尾標點／引號／emoji 結尾＝講完了，原樣保留；只有尾巴明顯是半句碎片（最後一個句尾標點在 60% 後）才修到句尾；其餘原樣保留不加省略號
export function finishReply(s) {
  const text = (s || '').trimEnd();
  if (!text) return text;
  const tail = text.slice(-1);
  if ('。！？…」』）)】》〉~～'.indexOf(tail) !== -1) return text;
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\uFE0F?$/u.test(text)) return text; // emoji 結尾＝完整回覆（靈魂要求用 emoji 表情）
  let last = -1;
  for (let i = 0; i < text.length; i++) {
    if ('。！？…'.indexOf(text[i]) !== -1) last = i;
  }
  if (last >= 0 && last + 1 >= text.length * 0.6) return text.slice(0, last + 1);
  return text;
}
// v2.12.94：模型偶爾暴走重複不可見字元（2026-12-13 探測實錄：回覆尾巴 💪🏽 後面跟了幾十個變體選擇符，
// 畫面上是一長串怪字、還會污染下一輪上下文）——連續重複的變體選擇符／ZWJ／膚色修飾收成一個、
// 標點連打上限 4 個、同一個 emoji 連打上限 6 個，正常講法（❤️／！！！／😂😂😂）不動
export function cleanReply(s) {
  if (!s) return s;
  return s
    .replace(/([\uFE0E\uFE0F])\1+/g, '$1')
    .replace(/\u200D{2,}/g, '\u200D')
    .replace(/([\u{1F3FB}-\u{1F3FF}])\1+/gu, '$1')
    .replace(/([\u{1F3FB}-\u{1F3FF}])[\uFE0E\uFE0F]/gu, '$1') /* 膚色後面接變體選擇符是無效序列（暴走殘留），拿掉 */
    .replace(/([。！？~～])\1{4,}/g, '$1$1$1$1')
    .replace(/(\p{Extended_Pictographic}\uFE0F?)\1{6,}/gu, (m, e) => e.repeat(6));
}
export function trimToSentence(s) {
  const text = (s || '').trimEnd();
  let last = -1;
  for (let i = 0; i < text.length; i++) {
    if ('。！？…'.indexOf(text[i]) !== -1) last = i;
  }
  if (last >= 0 && last + 1 >= text.length * 0.5) return text.slice(0, last + 1);
  return text + '…';
}

async function fetchCompletion(apiKey, p) {
  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://time8hcf.pages.dev/',
      'X-Title': 'TIME 8',
    },
    body: JSON.stringify(p),
    signal: AbortSignal.timeout(30000),
  });
  return upstream;
}

const CF_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
async function callWorkersAI(ai, payload) {
  try {
    const run = ai.run(CF_MODEL, {
      messages: payload.messages,
      max_tokens: payload.max_tokens,
      temperature: payload.temperature,
    });
    const out = await Promise.race([run, sleep(25000).then(() => { throw new Error('cf timeout'); })]);
    const text = (typeof out?.response === 'string' ? out.response : out?.choices?.[0]?.message?.content || '').trim();
    if (text) {
      // v2.12.86：整段英文（無中文）視為模型跑偏，退 OpenRouter 備援（靈魂要求台灣繁體中文；萃取回 NONE 是短字串、不受影響）
      if (text.length > 30 && !/[\u3400-\u9FFF]/.test(text)) return { error: 'cf non-chinese', detail: CF_MODEL + ' non-chinese reply' };
      return { reply: finishReply(text) };
    }
    return { error: 'cf empty', detail: CF_MODEL + ' empty ' + JSON.stringify(out).slice(0, 160) };
  } catch (e) {
    return { error: 'cf failed', detail: CF_MODEL + ' ' + String(e && e.message || e).slice(0, 160) };
  }
}

async function callUpstream(apiKey, payload) {
  let lastErr = { error: 'AI 暫時沒回應，請稍後再試', status: 502 };
  for (const model of MODELS) {
    const p = { ...payload, model };
    for (let attempt = 0; attempt < 2; attempt++) {
      let upstream;
      try {
        upstream = await fetchCompletion(apiKey, p);
      } catch {
        lastErr = { error: 'AI 連線失敗，請稍後再試', status: 502 };
        break;
      }
      // 上游 429 是短暫突發限流：第一次先等 1.5 秒重試一次，不要直接說沒額度
      if (upstream.status === 429 && attempt === 0) {
        await sleep(UPSTREAM_RETRY_DELAY_MS);
        continue;
      }
      if (!upstream.ok) {
        let detail = '';
        try { detail = (await upstream.text()).slice(0, 220); } catch {}
        if (upstream.status === 429) { lastErr = { error: '現在問的人有點多，等一下再問。', status: 429, detail: model + ' ' + upstream.status + ' ' + detail }; break; }
        lastErr = { error: 'AI 暫時沒回應，請稍後再試', status: 502, detail: model + ' ' + upstream.status + ' ' + detail };
        break;
      }
      let data = null;
      try { data = await upstream.json(); } catch { lastErr = { error: 'AI 暫時沒回應，請稍後再試', status: 502 }; break; } /* v2.12.68：上游回非 JSON 時換備援模型（舊版直接丟例外、整支代理 500） */
      const reply = data?.choices?.[0]?.message?.content?.trim();
      if (!reply) { lastErr = { error: '有點問題，等吧！我去問我大哥榮德..', status: 502, detail: model + ' empty ' + JSON.stringify(data).slice(0, 220) }; break; }
      // v2.12.60：撞到 token 上限被截成半句時，同模型接一通續寫把話講完；續寫失敗就修尾巴，不給半句話
      if (data?.choices?.[0]?.finish_reason === 'length') {
        try {
          const cont = await fetchCompletion(apiKey, {
            ...p,
            messages: [...p.messages, { role: 'assistant', content: reply }, { role: 'user', content: '（接著把剛才沒講完的話講完，不要重複已經講過的內容）' }],
            max_tokens: CONTINUE_TOKENS,
          });
          if (cont.ok) {
            const cdata = await cont.json();
            const tail = cdata?.choices?.[0]?.message?.content?.trim();
            if (tail) return { reply: stitchReply(reply, tail) };
          }
        } catch { /* 續寫失敗走修尾巴 */ }
        return { reply: trimToSentence(reply) };
      }
      return { reply };
    }
  }
  return lastErr;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey && !env.AI) return json({ error: 'AI 未設定' }, 500);

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: '請求格式錯誤' }, 400);
  }
  // 背景記憶萃取（body.extract === true）走獨立額度，絕不吃使用者提問的額度
  const isExtract = body && body.extract === true;
  if (isExtract) {
    if (rateLimited(extractHits, ip, EXTRACT_RATE_LIMIT)) return json({ error: '萃取太頻繁，稍後再試' }, 429);
  } else {
    if (rateLimited(hits, ip, RATE_LIMIT)) return json({ error: '問太快了，休息一下再問我。' }, 429);
  }

  const messages = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  const clean = messages
    .filter((m) => m && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  const totalChars = clean.reduce((n, m) => n + m.content.length, 0);
  if (!clean.length || totalChars > MAX_CHARS) return json({ error: '訊息太長或為空' }, 400);

  const payload = {
    messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...clean],
    max_tokens: MAX_TOKENS,
    temperature: TEMPERATURE,
  };
  let result = null;
  if (env.AI) {
    result = await callWorkersAI(env.AI, payload);
    if (result.reply) return json({ reply: toTraditional(cleanReply(result.reply)) });
  }
  if (!apiKey) return json({ error: 'AI 暫時沒回應，請稍後再試', detail: (result && result.detail) || 'no upstream' }, 502);
  result = await callUpstream(apiKey, payload);
  if (result.reply) return json({ reply: toTraditional(cleanReply(result.reply)) });
  return json({ error: result.error, detail: result.detail || '' }, result.status);
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { Allow: 'POST, OPTIONS' } });
}
