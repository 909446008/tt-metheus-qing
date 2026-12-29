const poseRule = '动作写成可见姿态：在人物栏用英文短语交代本人正在做什么、身体朝向及必要支撑，不只写抽象动词或情绪。同一动作有多种坐法、方向或接触方式时，写明能区分它们的关键细节；骑马、自行车、摩托车未说明特殊坐法时，采用正常跨坐、双腿分居坐骑或车体两侧、朝行进方向，正文明确侧坐、倒坐等则按正文。每位骑乘者都明确astride或正文指定的坐姿，不能仅写sitting或seated。镜头侧拍不等于人物侧坐。有明确互动时，双方各写自己的姿态、相对位置与必要接触点，公共描述写共享对象和核心事件；区分并排同向、相对而坐、从身后接触，共用坐骑或座位须明确同一对象及前后位置。只补决定动作的可见细节，不推算关节角度，不臆造左右手。';
export const NAI_INTERACTION_RULE = poseRule + '存在可靠NAI动作标签时，在双方人物栏配对使用source# / target# / mutual#；例如单向拥抱对应source#hug与target#hug，双方相互拥抱才都用mutual#hug，仍须保留自然语言姿态。';

export const COMIC_WEAR_RULE = 'wear键用档案衣物编号，缺编号用完整衣物短语。完全脱下写off:true，穿回写off:false。state仅记持续有效的穿法、破损、湿污。每项用2～6个英文单词概括部位和结果，可并列，不重复款式或动作。变化时重写该件完整状态，脱下只保留衣况，无则state:null。';
export const FAST_COMIC_WEAR_RULE = 'text只写款式。初建也分记穿搭状态wear，键用衣物编号（新衣new编号，无编号用完整单件短语）。英文fit写穿法如解开两扣，condition写衣况如袖口破损。仅改变化项，恢复该项填null。整件离身才写off:true，仍穿写off:false，未知省略。脱上衣不等于脱整件连身衣。';
export const FAST_EXPOSURE_RULE = '当格明确上身没有穿衣而下身仍有衣物，在该人物tag写topless female或topless male；确认全身无衣物写completely nude。仅掀起或褪下一部分时描述露出范围与仍穿着的衣物。衣物没入镜、画格裁切或档案缺失不代表裸露。';
export const INTIMATE_APPEARANCE_RULE = '设定明确时，chest记胸部整体轮廓，nippleAppearance单列乳头与乳晕的已知形状、颜色和大小。缺少准确标签时用英文短语；临时状态不入档。';
export const FIXED_LOOK_DETAILS_RULE = '保留原文明确写到的肤色和可见质感；胸型、腰胯等细节分别写入对应部位，body只概括整体体格。特征用短英文标签，去比喻、程度与同义词。身高、尺寸、罩杯依据明确的视觉特征写体形与比例，不堆数值或猜不确定的外形。';
export const FIXED_COMIC_LOOK_RULE = `固定外貌字段：fandom/sex/age/hair(仅首档初值)/skin/face/eyes(瞳色)/eyeShape(眼形)/brows/nose/lips/body(整体体格)/height/chest/waist/hips/extra。${FIXED_LOOK_DETAILS_RULE}未知留空，画格按可见范围复用。只提瞳色不改眼形。衣着到当前造型。${INTIMATE_APPEARANCE_RULE}`;

export const GARMENT_SLOT_RULE = '新衣add/replace写slot（上装、下装、连身、外搭、上身内衣、下身内裤、袜品、鞋履、头饰、颈饰、手饰、腰饰、其他配饰、待归类）。';
const editOperations = (positioned:boolean) => `wardrobeEdits按编号填。kind限add/replace/refine/remove，${positioned ? 'add/refine填sourcePosition（依据段P编号），不用quote；replace/remove须用quote逐字引用换装或丢弃原文。' : 'quote逐字引用正文。'}refine用原编号，text仅填新增款式细节。add用new1、new2等新编号，text写一件新衣；replace同用新编号，from填被换掉的旧编号或数组。永久丢弃用旧编号和kind:"remove"。`;
export const WARDROBE_REPLACEMENT_RULE = '旧衣已脱，后文穿上的新衣明确接替同一件衣物的用途，引用穿上新衣的原句并用replace指向旧编号，即使中间跨楼或有别的事件。穿回原衣只改wear，暂放待穿或另加一层时保留旧衣，不按部位批量删衣。';
export const WARDROBE_EDIT_OPERATIONS = editOperations(false);
const editRule = (positioned:boolean) => `${editOperations(positioned)}同批同角色沿用编号。简称和画外衣物沿用原档。${WARDROBE_REPLACEMENT_RULE}临时穿法、破损、污渍、湿透只走wear，锁定款式也可写wear。${positioned ? "首次逐件add，之后只记变化及漏件。" : "已有档案只写变动，首次才写完整wardrobe。"}`;
export const COMIC_WARDROBE_EDITS_RULE = editRule(false);
export const FAST_INNERWEAR_RULE = '上下身内衣各自归档，首次明确时用add，穿脱用wear。只有明确没穿才记no bra或no panties，穿回清除对应项。内衣裤明确可见才选入画格；明确不穿时只在对应部位入镜的格子写出。未知留空。';

export const COMIC_WARDROBE_EXAMPLE = '{"name":"人名","tag":"reaching for the door","wardrobeEdits":{"new1":{"kind":"replace","from":["旧上衣编号","旧裤子编号"],"text":"green linen dress","sourcePosition":"P2","quote":"她脱下上衣和长裤，换上亚麻绿裙"}},"outfitView":["new1","鞋子编号"]}';

/** Shared concise contract for all three analysis modes. No additional model
 * pass, visible checklist, exhaustive pairwise comparison or reasoning report. */
export const comicVisualRules = (fast = false, mode?:'classic'|'floor', pov = false) => `【共同画面约束｜直接落实，不输出检查报告】
只用画面讲故事。对白情绪用动作与表情表达，省略文字、气泡、旁白和拟音。
连续场景沿用光源、明暗与色调，只在正文写明转场、时间或光源变化时更新；人物固有颜色与环境光分开。
${pov ? '沿用前文未改变的支撑与物品归属。' : `每格只定格一个时刻；先后动作择关键瞬间或拆格。站、坐、躺应有合理支撑；持物、接触和衣着状态按正文延续。手臂等部位的主动作与伴随动作冲突时保留主动作，把伴随项写成状态或拆格，仅在消除歧义时指定左右手。遮挡与裁切按可见范围处理；接触或换装时写清衣物仍归谁、遮到哪里，避免肢体或服饰串人。`}
${pov ? poseRule : NAI_INTERACTION_RULE}
${pov ? '人物tag先写本人姿势、与玩家的互动，再写外貌穿搭。仅非玩家角色之间的互动另填images[].interactions：source/target照抄姓名，sourcePose/targetPose写各自动作（插件前置，tag勿重复），action填可靠词如hug，mutual仅双向时true。' : `同格有明确互动时，用images[].interactions记录双方关系：panel照抄画格位置句，source/target照抄人物名；sourcePose/targetPose由插件前置。每人每格只在首次互动写本人基础姿势、支撑与相对位置，后续互动只写新增动作和接触点。以对方躯干为参照写清面向、背向或同向，视线与镜头方向另算，未指定时按接触定合理朝向，后续同一动作沿用。每组关系单列，action有可靠词就填，如hug；mutual:true仅限相互做同一动作。独立或跨格不建关系。人物tag不复述互动，保留独立动作、反应和当格可见特征。`}
【NSFW画面｜按正文与本格实际可见内容写】
分级为 NSFW 的页面，先按正文判断本格实际可见什么，再写提示词。区域词、状态词不能代替具体部位。身体部位、衣物边界、接触路径、高低差与支撑点优先用可靠英文视觉标签；人物相关项落进该人物的描述。选拍性行为时，公共画面栏写明具体行为及当下是准备、进行还是结束；抱、扶、坐等伴随姿势不能代替核心行为。六项规则按各格实际内容落实：
1. 表情神态：潮红（blushing）、失神、咬唇（biting lip）等，脸入镜才写正文支持的可见反应。准备格和反应格只写当格内容。
2. 体位姿态：有贴合画面的标准体位词就用，例如 missionary、cowgirl、doggystyle、mating press。复杂相对位置用简短英文交代，避免含糊到让画画错位。
3. 体液交互：sweat、cum、saliva 有正文依据且入镜才写其附着位置与可见状态，例如 sweat running down neck；不可见不写。
4. 衣物脱卸边界：只沿用正文或前文明确仍成立的穿脱状态。移位衣物写清归属、移到哪里和仍遮住哪里，例如 clothes pulled down to thighs、shirt lifted up to collarbone。角色档案的款式不能推出衣物已移位或已脱下；未知的褪下位置、裸露和全脱状态不要补写。隔着衣物的动作按原样画；正文已确认的衣物、接触和可见部位须相容。${fast ? FAST_EXPOSURE_RULE : ''}
5. 可见身体部位：正文写了裸露、脱掉、插入、含住、射出，且该格可见对应部位时，写出具体名称，例如 nipples、areolae、penis、pussy、labia、clitoris、anus。${fast ? '在同一人物栏沿用档案中该可见部位的已知特征；正文明确变化时用当格状态。' : ''}只写 nude、topless、no bra、spread legs 不能替代这些信息。区分完全露出、局部露出与遮挡；头发、手或角度挡住时按遮挡处理。第一焦点确实是某部位时才可按权重规则微权，避免整页都加权。
6. 接触与人体支撑：写清可见部位归属、接触路径及与身体的连接，避免悬浮、穿模或被家具吞没。例如 hand between spread thighs。桌子、床沿、沙发等按需要说明谁坐、躺、站或跪、高低差、支撑和着力点；手部着力按动作决定。局部特写保留足以说明双方接触和归属的肢体或承托面，不补画裁掉的部分。
fandom只表示人物本人身份，同人默认保留原作辨识，原创按固定库保留外貌；不为建档重做原作外貌与穿搭。正文明确改设或换装优先。cosplay是临时穿着，不把被cos的角色写入本人的fandom或永久changes；保留本人脸和体型，假发、美瞳等只按正文临时改变。
【cosplay来源完整性｜优先于精简】每张图中每位cosplay穿着者的首次入镜都必须单列cosplay:{character:被cos角色的可靠英文名,work:所属作品英文名,costume:已明确的服装/皮肤版本}。正文或资料已明确的作品和角色必须保留，不能因为此前提过、未换装、关闭nl或追求简短而省略；同图后续画格沿用本图来源。仅确实无法可靠确定的作品或版本才省略，不编造。程序已确认表用于照抄完整字段，不是少写许可。结束cosplay明确写cosplay:null，换对象或版本从生效位置更新。不输出考据或检查报告。
兼容旧写法时必须给完整英文来源短句，例如“cosplay, wearing 被cos角色's 明确版本 outfit from 作品.”，不能只写“角色名 costume”“角色名 cosplay”这类无作品的缩写。最终每个可见衣着人物的NAI提示词都要有完整已知来源和镜头内可见衣饰；特写裁切不表示结束cosplay。
${fast ? `衣着只归本人，不进公共画面栏。每件用紧凑名词短语，保留可辨的品类、色材、版型、领袖、长度、关键设计和叠穿连接；连身款只编一件。款式后只附可见状态，不写造成变化的动作，不重述身材。未知留空。
${FAST_INNERWEAR_RULE}` : '衣着只归本人，不进公共画面栏。单件衣物用一个英文短语，件内细节用with或and连起来。按正文保留衣类、版型、领肩、袖型、衣长腰线、下摆裤脚、固定方式、颜色、材质和设计细节。连身衣保持一件，配件跟所属衣物走。特殊叠穿、覆盖与连接写清，束带写起点、路径和接点。自然褶皱不算接缝，超薄或反光不等于透明，未知细节留空。'}
${fast && mode==='floor' ? '衣着直接写入每格本人的英文tag。以上楼档案为起点，以画面当时的穿着为准。后文可补充当时已穿衣物的款式，不提前套用后续换装或穿脱。保留已知具体款式，按入镜范围写明衣物及现状，区分穿着与手持，脱下的不穿回。锁定款式优先，穿脱仍依剧情。无需返回衣物编号、衣物选择或档案变更。' : `${editRule(fast && mode!=='classic')}
配置变化写在characters的本人条目。跨段换装的sourcePosition填引文所在的P编号，未编号的本楼前文只引用能唯一对上的原文。${fast ? GARMENT_SLOT_RULE+'同件只记一次，可独立脱下的部件分开。' : '示例'+COMIC_WARDROBE_EXAMPLE+'。outfitView列可见衣物编号，局部特写无衣物填[]；'}已穿衣物完全被挡住填clothingHidden:"occluded"。
${fast ? '本人穿搭档案为空且正文明确衣着时，在本人wardrobeEdits用add逐件建档，quote逐字引用正文，已有档案只记变化。自行搭配只写本格tag，勿写入clothing或档案。clothing引用new编号。按本格正文选，未换装沿用档案原款。全身检查上装或连身、下装，特写只选入镜衣物。已知衣物写{"id":"衣物编号","state":"当格可见的非正常状态"}，无状态省略state。新衣用已建档的new编号，或{"text":"当格款式","replaces":["被替换编号"]}，无替换省略replaces。旧档一条混写多件、其中一件已脱时，用text单写仍穿着的衣物。无入镜衣物填[]，离身衣物只在动作或场景里写。锁定衣物用原编号，穿脱随剧情。clothing只管本格；存档另写wear/wardrobeEdits。' : '换衣前沿用旧衣，未建档衣物可写入人物tag。'}`}
${pov ? '局部变化不取代持续动作。' : '每格定一个时刻，各格独立取景、定姿和写人。每页都要重述仍成立的关系。Base主格先写持续姿势（谁在上/下、前/后，朝向、支撑与共同对象），再写当下动作，可用多句。明确姿势名和必要空间关系都保留。小格只点明该格构图和焦点，换姿另写新关系。人物只在自身裁切与本格不同或需要锁定特写部位时写取景，不补画外细节。'}
【所有英文画面字段】用逗号分隔的视觉Tag，不翻译成散文。常见特征用1～3词，如宝石般的蓝眼睛只写blue eyes。删比喻、程度副词、气氛渲染和无关微动作，不堆同义词。复杂款式可用短语，只有动作关系、空间与布局需要时才用短句。人物栏分别写本人动作、可见外貌、衣着和反应，每个特征只写一次；特写只写入镜部分。动作涉及衣物时只点物件和接触位置，色材与状态归衣着，不重复描述。
${fast ? '人物和场景的视觉描述用英文。入镜档案若含中文（含编号衣物、已锁定外貌），在该人物条目的visualTranslations填{"原中文短语":"对应英文视觉词"}，逐字保留中文键和颜色、剪裁等限定信息。只用于出图；角色名与存档原文照旧。穿回已脱的衣物同时写wear中的off:false。' : ''}
${pov ? '单图只画眼前一个场景，不分格。' : `每格用唯一且一致的位置短句；页描述和该格人物复用同一句。主格由事件决定，位置不固定在末尾或下方；主格不足4人时经典四格保留四格，其余自然选择格数。`}
同格人物条目与画面左右顺序一致，挨近或接触时用简短相对位置说明归属，不为防串强行分开人物。每人明确自己的可见衣着，不能让一人留空而借用旁人的服装。
negative是逐人物可选排除词：同格多人尤其贴近时，优先写少量确有串位风险、与本人当前外观互斥的具体发型、衣物或饰物；共享衣物、可合理叠穿的衣物、本人正确特征和泛化颜色不排除，不输出逐人比较过程。没有可靠项省略。逐人物正面衣着先写明确，负面词不替代正面词。`;

export const COMIC_VISUAL_RULES = comicVisualRules();
