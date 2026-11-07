#!/bin/sh
# PID 1 in the guest.
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
mount -t proc proc /proc
mount -t sysfs sys /sys
mount -t devtmpfs dev /dev
mount -t tmpfs -o mode=1777,size=512m tmp /tmp
mount -o remount,rw /
modprobe virtio_console 2>/dev/null
modprobe virtio_net 2>/dev/null
hostname sandbox

# No default route: only the forwarded addresses on this network answer.
ip link set lo up
ip addr add 10.0.2.15/24 dev eth0 2>/dev/null
ip link set eth0 up 2>/dev/null

mount /dev/vdb /work
chown -hR task:task /work

# The out-of-memory killer takes the task's processes, never the channel to the manager.
echo -1000 > /proc/self/oom_score_adj
node /opt/agent.mjs
poweroff -f
