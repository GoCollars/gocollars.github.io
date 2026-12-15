# OpenPAL 0.1.0 数据包与任务规则

OpenPAL 让不同团队能追溯一条记录的来源、解释它的标签，并核验它与动物的关系。本文与 [English version](OpenPAL-en.md) 对应。欢迎在 [GoCollars GitHub](https://github.com/GoCollars/OpenPAL/issues/new) 提议新的数据适配器、补充字段或复现实验。

**宠物与动物纵向数据开放标准 · Open Pet & Animal Longitudinal Data Standard**

[OpenPAL 代码仓库](https://github.com/GoCollars/OpenPAL/blob/main/README.zh-CN.md)提供命令行工具、两个内置任务和合成音频示例。代码采用 Apache-2.0 许可，数据集沿用各自的条款。

在 Python 3.11 或更高版本中安装 [OpenPAL](https://pypi.org/project/openpal/)，然后查看内置任务。

```bash
python -m pip install "openpal[imu]==0.1.0"
openpal tasks
```

## 数据包

从 `metadata/manifest.json` 开始。清单记录上游来源、输入文件的 SHA-256、包内文件、表结构、覆盖范围、访问条件和条款。发布 ID 对剔除自身 ID 后、按键排序的 JSON 清单计算 SHA-256。验证发布真实性时需从另一个可信渠道取得预期 ID。文件重新编码可能改变 ID。

默认从清单继承物种、来源命名空间和时钟，字段可提供更具体的定义。每行有表内唯一的字符串 `record_id`，以及用于定位原始行、片段、归档成员或源键的 `source_locator`。全局记录键由命名空间、发布 ID、表和记录 ID 组成。没有记录的表允许省略。

| 路径 | 每行的含义与关联方式 |
| --- | --- |
| `data/entities.parquet` | 已核验身份的动物。`animal_ref` 用冒号连接来源命名空间与 `subject_id`，`evidence_ref` 指向上游证据。来源不同的同号动物分别保留。 |
| `data/sessions.parquet` | 一次采集。`session_id` 在发布内有效。`max_error_ms` 是已知的最大同步误差，缺失时无法做精确跨设备配对。 |
| `data/events/part-0.parquet` | 一段带标签的区间。`asset_ref` 指向对应资产。起止位置以信号起点为零、以秒计，包含起点、排除终点。不同标注层可以重叠。 |
| `data/reports.parquet` | 一条源记录，保留原单位和标签。允许缺少动物键或关联录音。 |
| `assets/index.parquet` | 一个原始数据流或文件。`uri` 是包内相对路径，`frames` 为每通道采样数或源行数，`sample_rate` 单位为 Hz，`sample_width` 为每通道采样字节数，`axes` 说明源列顺序。 |
| `metadata/codes.parquet` | 一个字段中的标签。`field` 说明标注维度，`raw_label` 保存标签值。若转换器展开简写，也可分别保留原码。 |
| `metadata/splits.parquet` | 一只动物的集合归属。`split` 取 train、val 或 test。资产原有的 `source_split` 可单独保留，动物级划分需要独立核验。 |

其余字段遵循原始定义，转换器须说明所做的变换。未知单位保持未知；缺失值不能推断为阴性。Gruen 每日均值仅计入有限的分钟值。ADTB BR 计数只反映非空字段，信号有效性需另行检查。

## 校验与合并

`openpal validate PACKAGE` 检查文件、类型、行数、身份、引用、事件边界和重复项清单。结构错误会返回非零退出码。报告分别列出身份、数据泄漏、冲突和许可问题。UNKNOWN 和 RESTRICTED 需要审查。商业任务在权限未核实时无法通过。研究任务校验通过后，源资产发布仍遵循原发布方条款。

`metadata/duplicates.json` 按相同的文件哈希、解码信号哈希和上游母录音标识分组。音频哈希覆盖 PCM 字节；IMU 按轴顺序对小端 float64 数值计算哈希。不同类型的组可能重叠。只在可比较的片段级标签上检查分歧。缺少母录音标识、近似重复、未核实的时间对齐仍会影响判断。

`openpal merge` 保存相对路径与发布 ID，拒绝在同一命名空间内合并不同快照，并重新扫描跨包重复组。联合清单应来自可信来源。逻辑合并不会自动认定数据来自同一只动物、同一场次或同一时钟。

## 研究任务

任务 YAML 规定有序类别、输入和评测划分。执行 `openpal tasks` 查看任务及分组名单。训练前执行 `openpal validate PACKAGE --task TASK --strict`，其中 `TASK` 可以是 `dog_behavior`、`cat_context` 或 YAML 文件路径。跨集合或冲突组中的所有资产都会剔除。剔除后若指定集合为空或动物名册不完整，任务校验失败。还需检查提取后的类别和窗口覆盖范围。

- [DogMove](https://doi.org/10.1016/j.dib.2022.107822) 按轴名和源列顺序读入 100 Hz 颈部信号。两秒窗口内每个采样点须恰有一个目标行为且全窗一致。多相滤波降至 50 Hz，裁取中间 96 个采样点。通道均值及标准差只用训练窗估算，标准差下限为 1e-6。
- [CatMeows](https://zenodo.org/records/4008297) 将原始 8 kHz 有符号 16 位 PCM 转成 float32 并除以 32768。预测目标为录制情境。波形输入排除文件名、主人编码和动物 ID。跨包训练要求采样率、目标语义、类别和已核验名册兼容。

数据集公开 `ids`、`stats` 和 `excluded_assets` 便于审计。复现时保留任务哈希、发布 ID、随机种子、模型配置和预测结果。IMU 加载器在内存中构建数据，音频按需读取。
