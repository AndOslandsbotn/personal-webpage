---
title: Effective resistance on point clouds
description: "Resistance between points and between regions, as the cloud gets denser and a clamp closes."
layout: effective-resistance
turning:
  ramp: ["#12707a", "#74a9a8", "#cdbfa9", "#d98462", "#b23a2e"]
  across: 135
---
## The graph

The vertices are the centers of an ε-cover of the point cloud, with an edge between centers closer than ρ. An edge weighs 1 (counting measure), or the product of its two Voronoi masses (Voronoi-mass measure). The cloud is shaded by the voltage.

## Good to know

- Effective resistance also depends on width, not only on length.
- The clamp is evenly sampled, so there the counting measure gets the ratios between regions right, although R → 0.
- The closing clamp is a calculation on this scan, not a result from the paper. Its jaws connect when their nearest points are closer than the longest edge, 6 mm.
- There are other corrections of the resistance between points, for example in [Getting lost in space](https://papers.nips.cc/paper_files/paper/2010/hash/0d0871f0806eae32d30983b62252da50-Abstract.html).

## Read more

- [The paper](/publications/erms-2023/) and [the code](https://github.com/AndOslandsbotn/Effective-resistance-in-metric-spaces-experiments)
- [Hitting and commute times in large random neighborhood graphs](https://jmlr.org/papers/v15/vonluxburg14a.html), on the trivial limit
- The clamp is from the [YCB Object and Model Set](https://www.ycbbenchmarks.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
