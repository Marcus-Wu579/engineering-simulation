import catalog from './catalog.json' with { type: 'json' };
import research from './research.json' with { type: 'json' };

export { catalog, research };
export const STEPS = [
  {id:'arrival',title:'到货登记',short:'到货',subtitle:'先建立货物与批次的对应关系',input:['箱实例编号','到货批次及时间','货单或标签信息'],output:['登记记录','待识别货物清单'],owner:'封景皓定义流程；吴秋澄定义记录',recipient:'测量称重节点',start:'收到来料及可关联的编号。批量、搬运单元和到达方式待确认。',complete:'每件货物能追溯到所属批次；无法识别的货物进入待处理。',recovery:'编号缺失或重复时先核对，不能用新的随机编号掩盖重复登记。',equipment:'卸货装置与搬运单元待确认'},
  {id:'measure',title:'测量称重',short:'测量',subtitle:'取得箱体外尺寸、总质量与编号',input:['待识别货物','目录或实测外尺寸','称重或货单质量'],output:['带来源的箱体属性','测量异常及缺失项'],owner:'封景皓整理设备依据；吴秋澄定义字段',recipient:'分拣缓存与算法输入校验',start:'编号已登记，明确尺寸和质量来自测量、货单还是仿真。',complete:'编号、外尺寸和总质量关联成功；测量状态明确。',recovery:'失败后重测或核对货单；包装限重不能填入实际箱重。',equipment:'SICK DWS Dynamic Eco（候选）'},
  {id:'sort',title:'分拣缓存',short:'缓存',subtitle:'按已明确的业务规则组织待放置货物',input:['货物属性','目的地或处理要求','可调整顺序的范围'],output:['待放置队列','缓存状态及异常'],owner:'封景皓整理业务规则；张馨予核对供货条件',recipient:'方案求解节点',start:'分拣依据、缓存容量与供货顺序已明确。',complete:'队列可说明每件货的去向、优先级与可见信息。',recovery:'分拣规则未确认时保留待确认，不按重量自动决定去向。',equipment:'Dorner 2200输送段（候选）；分流机构待确认'},
  {id:'plan',title:'方案预览',short:'规划',subtitle:'使用当前垛态与剩余货物生成可执行候选',input:['已确认场地边界','当前垛态及状态版本','剩余货物与硬约束'],output:['方案ID与所依赖版本','位置、朝向与执行顺序','未放入原因及校验结果'],owner:'张馨予求解与校验；吴秋澄调用',recipient:'樊振雄展示；执行端读取',start:'场地、实例货单与约束输入有效，当前状态一致。',complete:'候选通过规定的硬约束检查，仍依赖当前有效状态。',recovery:'无有效方案时显示原因并暂停；惩罚分数不能代替硬约束通过。',equipment:'遗传算法与校验器待接入'},
  {id:'execute',title:'搬运落位',short:'执行',subtitle:'计划位置与已确认位置分别记录',input:['有效方案及版本','源目标位姿与动作前提','机器人、夹具与物理模型'],output:['执行任务状态','落位确认或失败原因','带来源的当前位姿'],owner:'樊振雄控制界面；算法端确定MuJoCo负责人',recipient:'吴秋澄更新状态；张馨予核对约束',start:'任务、设备可达性及执行条件已验证，所依赖方案仍有效。',complete:'收到落位确认后才计入已完成；播放结束不等于确认成功。',recovery:'接触、抓取或落位异常时暂停，保留在途状态并由执行端处理。',equipment:'ABB机器人与VGP20抓具（候选，适配待核）'},
  {id:'feedback',title:'反馈重算',short:'反馈',subtitle:'状态变化后保留已完成结果，调整剩余任务',input:['已确认状态及事件','新来料或位置变化','当前在途与待执行任务'],output:['新的状态版本','旧计划失效记录','重算请求或继续执行条件'],owner:'吴秋澄协调；张馨予重算；樊振雄反馈状态',recipient:'方案求解节点与前端展示',start:'取得真实或明确标注的仿真反馈，判断是否影响当前计划。',complete:'新方案与当前状态版本一致，且通过校验后接续任务。',recovery:'在安全节点暂停；旧结果过期则重新核对状态，不能直接继续。',equipment:'状态与事件接口待共同约定'},
];

export const SCENARIOS = {
 normal:{label:'正常入口',step:'arrival',title:'等待有效输入',message:'本页是交互草图。尚未创建到货批次，输入与数据来源确认后开始作业。',recovery:'先确认场地、实例货单与工序规则。'},
 measurement:{label:'测量信息缺失',step:'measure',title:'测量结果待补齐',message:'箱体编号已登记，但外尺寸或实际总质量仍缺失。',recovery:'重测或核对货单，记录来源；不得用目录包装限重代填。'},
 outdated:{label:'旧方案已失效',step:'feedback',title:'等待基于当前状态重算',message:'当前垛态发生变化，原方案依赖的状态已经过期。',recovery:'先在安全节点暂停，保留已完成与在途状态，再对未完成任务重算。'},
 placement:{label:'落位尚未确认',step:'execute',title:'等待落位反馈',message:'动作播放与任务确认是两个状态。未收到确认的箱体不计入已完成。',recovery:'由执行端确认当前位置或处理异常后，再更新货物与空间状态。'},
 incoming:{label:'新来料进入',step:'feedback',title:'新来料等待纳入计划',message:'新增来料先登记和测量，不直接写入旧方案或当前垛态。',recovery:'校验新数据，按约定触发安全暂停及剩余任务重算。'},
};

export function geometryDimensions(row) {
  if (!row?.dimension_basis?.startsWith('外径')) return null;
  const values=[row.length_mm,row.width_mm,row.height_mm];
  if (!values.every(value=>Number.isFinite(value)&&value>0)) return null;
  return {length:values[0]/1000,width:values[1]/1000,height:values[2]/1000};
}

export function createResearchHandoff(ids=[]) {
  const cartons=ids.map(id=>{
    const row=catalog.cartons.find(item=>item.id===id);
    if(!row)throw new Error('未知箱型编号：'+id);
    return structuredClone(row);
  });
  return {
    schemaVersion:'scene-research/0.2',purpose:'scene-research-handoff',previewOnly:true,
    units:{length:'m',mass:'kg',up:'Y'},coordinateConvention:'X长、Z宽、Y高；包围盒底面中心；场地位置待确认',
    warehouse:null,stackArea:null,shipment:null,actualState:null,plan:null,
    referenceDesign:structuredClone(research.referenceDesign),painPoints:structuredClone(research.painPoints),sources:structuredClone(research.sources),
    candidates:{status:'候选未选定；不是实例货单',cartons,pallets:catalog.pallets,equipment:catalog.equipment,equipmentSupplement:catalog.equipmentSupplement},
    workflow:STEPS,openDecisions:catalog.openDecisions,assetReview:catalog.assetReview,
    capabilities:{optimization:false,physics:false,perception:false,execution:false},
  };
}
