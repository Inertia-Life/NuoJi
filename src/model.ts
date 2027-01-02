import { blank, makeFace, uid, type FaceData } from './document'
import { extraExamples } from './extraExamples'
import { parseBackup } from './backup'

export type Side = 'front' | 'back'
export type Review = { stage: number; reviewedAt: number; dueAt: number | null; mastered: boolean }
export type Category = { id: string; name: string; color: string; parent: string | null }
export type Card = {
  id: string
  title: string
  category: string | null
  starred: boolean
  review?: Review
  createdAt?: number
  updatedAt?: number
  front: FaceData
  back: FaceData
}
export type Project = {
  id: string
  name: string
  categories: Category[]
  cards: Card[]
  reviewDays?: number[]
}
export const colors = ['#43aa85', '#6295df', '#eaac4c', '#a185d6', '#ec8290', '#39a9bf', '#cb8860', '#8c99a2']
export const storageKey = 'nuoji.library.v1'
export const newProject = (name: string): Project => ({ id: uid(), name, categories: [], cards: [] })
export function newCard(category: string | null): Card {
  const now = Date.now()
  return {
    id: uid(),
    title: '',
    category,
    starred: false,
    createdAt: now,
    updatedAt: now,
    front: blank(),
    back: blank(),
  }
}
export function path(project: Project, id: string | null) {
  const result: Category[] = []
  while (id) {
    const cat = project.categories.find((c) => c.id === id)
    if (!cat || result.includes(cat)) break
    result.unshift(cat)
    id = cat.parent
  }
  return result
}
export function inGroup(project: Project, card: Card, id: string) {
  if (id === 'all') return true
  if (id === 'stars') return card.starred
  if (id === 'none') return !card.category
  return path(project, card.category).some((c) => c.id === id)
}

const bayes = {
  title: '贝叶斯定理',
  front: String.raw`贝叶斯定理描述了如何利用新的⟦观测证据⟧，来更新我们对某一事件发生概率的判断。

### 核心公式

$$P(A\mid B) = \frac{P(B\mid A)\,P(A)}{P(B)}$$

### 符号说明

| 符号 | 名称 | 含义 |
| --- | --- | --- |
| $P(A\mid B)$ | ⟦后验概率⟧ | 已知 $B$ 发生时，$A$ 发生的概率 |
| $P(B\mid A)$ | 似然 | 已知 $A$ 发生时，$B$ 发生的概率 |
| ⟦$P(A)$⟧ | 先验概率 | 观察到 $B$ 之前，$A$ 发生的概率 |
| $P(B)$ | ⟦边缘概率⟧ | 事件 $B$ 发生的总概率，且 $P(B)>0$ |`,
  back: String.raw`一批零件由甲、乙两台机器生产。随机抽到一件次品，它来自甲机器的概率是多少？

### 已知条件

| 机器 | 产量占比 | 次品率 |
| --- | --- | --- |
| 甲 | 60% | 2% |
| 乙 | 40% | 5% |

### 解题步骤

设 $A$ 表示来自甲机器，$B$ 表示抽到次品。先用⟦全概率公式⟧求次品率。

$P(B)=0.6\times 0.02+0.4\times 0.05=$ ⟦$0.032$⟧。

代入贝叶斯定理，得到 ⟦$P(A\mid B)=\frac{0.6\times0.02}{0.032}=37.5\%$⟧。`,
}
export function examples(): Project {
  const main = newProject('模式识别与机器学习')
  const cats = ['贝叶斯决策', '线性模型', '非线性分类', '聚类分析', '生成式模型'].map((name, i) => ({
    name,
    id: uid(),
    color: colors[i],
    parent: null as string | null,
  }))
  cats[4].parent = cats[0].id
  main.categories = cats
  main.cards = [bayes, ...extraExamples].map(({ title, front, back }, i) => ({
    id: uid(),
    title,
    front: makeFace(front),
    back: makeFace(back),
    starred: [0, 4].includes(i),
    category: cats[[0, 4, 1, 1, 2, 2, 2, 3][i]].id,
  }))
  return main
}
export function loadProjects(): { projects: Project[]; failed: boolean } {
  try {
    const data = localStorage.getItem(storageKey)
    if (data) return { projects: parseBackup(data), failed: false }
  } catch {
    return { projects: [examples()], failed: true }
  }
  return { projects: [examples()], failed: false }
}
