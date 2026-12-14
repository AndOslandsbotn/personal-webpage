---
title: LVM and UMAP side by side
description: "Interactive maps of 50,000 handwritten digits. Draw your own, and see where it lands."
layout: embedding-zoom
---
## What you see

Each picture has 784 pixels, so it is a point in 784 dimensions. Both methods turn those into a map with two or three. Neither of them saw which digit a picture shows. The colours were added afterwards.

- **LVM** treats the data as a network of resistors, and measures distances with voltages.
- **UMAP** is one of the most popular methods for maps like these.

LVM has two levels. Level 1 is one map of all the digits, and splits them into 14 regions. Level 2 is a new, more detailed map of each region. So trust the distances inside a region, but not those between two regions.

## Draw a digit

Your browser places your digit with both methods. The large number is the most common digit among the 10 nearest dots. The lines go to the 10 pictures that are most similar to yours, pixel by pixel.

## Who wins?

- **Speed: LVM.** In 2D, it makes the map in 1.5 seconds, and UMAP in 2.7. It places the 5,000 new digits about 4 times faster.
- **Memory: LVM.** In 2D, it keeps a quarter of the data.
- **Similar pictures: LVM.** Of the 10 most similar ones, about 2.5 are among the 10 nearest dots in 2D, and 0.8 for UMAP.
- **Mistakes: UMAP.** In 2D, it places 247 of the 5,000 new digits among the wrong ones, and LVM 303.

## How I compared them

- The times are from a laptop with an NVIDIA RTX 5060 graphics card, with NVIDIA's version of UMAP. On the processor, I used the standard UMAP library. There, both need about as long to make the map.
- LVM's regions do not depend on each other, so they are counted in parallel: the time of its map is level 1 plus the slowest region.
- Both methods have the settings of my experiments for the paper. For UMAP, that is 30 neighbours and a minimum distance of 0.

## Read more

- [Structure from Voltage](/publications/sfv-2026/), the paper behind the method
- [The code on GitHub](https://github.com/AndOslandsbotn/localized-voltage-maps)
- The digits are from MNIST, put together by Yann LeCun, Corinna Cortes and Christopher J.C. Burges.
